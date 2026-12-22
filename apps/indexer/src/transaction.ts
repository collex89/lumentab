import {
  Address,
  extractBaseAddress,
  FeeBumpTransaction,
  Networks,
  TransactionBuilder,
} from '@stellar/stellar-sdk';

/** The parts of a transaction that tell one payment protocol from another. */
export interface TransactionShape {
  /** Account that submitted the operation. */
  source: string;
  /** Account that paid the network fee. */
  feePayer: string;
  hasMemo: boolean;
  /** Unix seconds after which the transaction is invalid, or null if it never expires. */
  expiresAt: number | null;
  /** Set when the whole transaction is a single `transfer` call on a token contract. */
  directTransfer: { contract: string; signedAuthorizers: string[] } | null;
}

export function parseTransaction(
  envelopeXdr: string,
  networkPassphrase: string = Networks.TESTNET,
): TransactionShape {
  const outer = TransactionBuilder.fromXDR(envelopeXdr, networkPassphrase);
  const isFeeBump = outer instanceof FeeBumpTransaction;
  const inner = isFeeBump ? outer.innerTransaction : outer;
  const [operation] = inner.operations;
  const maxTime = Number(inner.timeBounds?.maxTime ?? 0);

  const shape: TransactionShape = {
    source: extractBaseAddress(operation?.source ?? inner.source),
    feePayer: extractBaseAddress(isFeeBump ? outer.feeSource : inner.source),
    hasMemo: inner.memo.type !== 'none',
    expiresAt: maxTime === 0 ? null : maxTime,
    directTransfer: null,
  };
  if (inner.operations.length !== 1 || operation?.type !== 'invokeHostFunction') return shape;
  if (operation.func.type !== 'hostFunctionTypeInvokeContract') return shape;

  const call = operation.func.invokeContract;
  if (call.functionName.toString() !== 'transfer') return shape;
  const signedAuthorizers = (operation.auth ?? []).flatMap(({ credentials }) => {
    if (credentials.type === 'sorobanCredentialsAddress') return [credentials.address.address];
    if (credentials.type === 'sorobanCredentialsAddressV2') return [credentials.addressV2.address];
    return [];
  });
  shape.directTransfer = {
    contract: Address.fromScAddress(call.contractAddress).toString(),
    signedAuthorizers: signedAuthorizers.map((address) =>
      Address.fromScAddress(address).toString(),
    ),
  };
  return shape;
}
