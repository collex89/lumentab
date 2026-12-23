import { lookup as dnsLookup, type LookupAddress } from 'node:dns';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { BlockList, isIP, type LookupFunction } from 'node:net';

const TIMEOUT_MS = 10_000;

const privateIpv4 = new BlockList();
for (const range of [
  '0.0.0.0/8',
  '10.0.0.0/8',
  '100.64.0.0/10',
  '127.0.0.0/8',
  '169.254.0.0/16',
  '172.16.0.0/12',
  '192.0.0.0/24',
  '192.168.0.0/16',
  '198.18.0.0/15',
  '224.0.0.0/3',
]) {
  const [address, prefix] = range.split('/');
  privateIpv4.addSubnet(address!, Number(prefix));
}
const publicIpv6 = new BlockList();
publicIpv6.addSubnet('2000::', 3, 'ipv6');
/** Ranges that wrap an IPv4 address, which could be a private one. */
const tunnelIpv6 = new BlockList();
tunnelIpv6.addSubnet('2001::', 32, 'ipv6');
tunnelIpv6.addSubnet('2002::', 16, 'ipv6');

export function isPublicAddress(address: string): boolean {
  if (isIP(address) === 4) return !privateIpv4.check(address);
  return publicIpv6.check(address, 'ipv6') && !tunnelIpv6.check(address, 'ipv6');
}

/** Checks the address being connected to, so a name can't pass a check and then change. */
const publicLookup: LookupFunction = (hostname, options, callback) => {
  dnsLookup(hostname, { ...options, all: true }, (error, addresses: LookupAddress[]) => {
    if (error) return callback(error, '');
    if (!addresses.every(({ address }) => isPublicAddress(address))) {
      return callback(new Error('it points to a private address'), '');
    }
    if (options.all) callback(null, addresses);
    else callback(null, addresses[0]!.address, addresses[0]!.family);
  });
};

/**
 * Posts JSON to a URL that a stranger chose, so it only talks HTTPS to public addresses and never
 * follows a redirect. `allowLocal` lifts that for testing on your own computer.
 */
export async function postWebhook(
  webhookUrl: string,
  body: unknown,
  { allowLocal = false } = {},
): Promise<void> {
  const url = new URL(webhookUrl);
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (!allowLocal) {
    if (url.protocol !== 'https:') throw new Error('it is not an HTTPS URL');
    // Node skips the lookup when the host is already an IP address.
    if (isIP(host) && !isPublicAddress(host)) throw new Error('it points to a private address');
  }
  const payload = JSON.stringify(body);
  const status = await new Promise<number>((resolve, reject) => {
    const request = (url.protocol === 'https:' ? httpsRequest : httpRequest)(
      url,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'content-length': Buffer.byteLength(payload),
          'user-agent': 'LumenTab',
        },
        signal: AbortSignal.timeout(TIMEOUT_MS),
        ...(allowLocal ? {} : { lookup: publicLookup }),
      },
      (response) => {
        resolve(response.statusCode ?? 0);
        response.destroy(); // Only the status matters.
      },
    );
    request.on('error', reject);
    request.end(payload);
  });
  if (status < 200 || status > 299) throw new Error(`it answered with ${status}`);
}
