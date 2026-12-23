import { StrKey } from '@stellar/stellar-sdk';

export const isAddress = (address: string) =>
  StrKey.isValidEd25519PublicKey(address) || StrKey.isValidContract(address);

export const INVALID_ADDRESS =
  'That is not a valid Stellar address. Addresses start with G or C and are 56 long.';
