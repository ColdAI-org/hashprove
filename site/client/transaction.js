// The transactions of this website, as the bytes that a wallet signs: two for a seal, and two for a vote. Hedera's SDK would make the
// pages a megabyte larger, so test/seal.test.mjs and test/miners.test.mjs compare the bytes with it.

import { unhex } from "./texts.js";

/** How long the visitor has to approve, in seconds. Hedera allows no more. */
export const VALID = 180;
const RENEW = 7_776_000; // 90 days, as Hedera's SDK has it

/** A number in protobuf: seven bits in each byte, the lowest first. */
function varint(number) {
  const out = [];
  let n = BigInt(number);
  for (; n > 127n; n >>= 7n) out.push(Number(n & 127n) | 128);
  return [...out, Number(n)];
}
/** Zero is left out: it is what a reader takes for a missing number. */
const number = (field, n) => (Number(n) ? [...varint(field << 3), ...varint(n)] : []);
const bytes = (field, b) => [...varint((field << 3) | 2), ...varint(b.length), ...b];
const text = (field, t) => bytes(field, new TextEncoder().encode(t));
/** An account, a topic, a token or a contract, such as 0.0.12345. */
const entity = (id) => id.split(".").flatMap((part, i) => number(i + 1, part));

/** A key as the mirror node shows it. */
function keyOf({ _type, key }) {
  if (_type === "ED25519") return bytes(2, unhex(key));
  if (_type === "ECDSA_SECP256K1") return bytes(7, unhex(key));
  if (_type === "ProtobufEncoded") return [...unhex(key)]; // several keys in one
  throw new Error(`This account has a kind of key that this page does not know: ${_type}.`);
}

/**
 * @param payer who signs and pays
 * @param start [seconds, nanoseconds]: from then on, Hedera takes it for three minutes
 * @param nodes any of these may take it, and each gets a copy of its own
 * @param most tinybars. The network refuses to charge more
 */
function transaction({ payer, start, nodes, most }, data) {
  const id = [...bytes(1, [...number(1, start[0]), ...number(2, start[1])]), ...bytes(2, entity(payer))];
  const copies = nodes.map((node) => {
    const body = [...bytes(1, id), ...bytes(2, entity(node)), ...number(3, most), ...bytes(4, number(1, VALID)), ...data(id)];
    return bytes(1, bytes(5, [...bytes(1, body), ...bytes(2, [])])); // the empty part is where the wallet puts the signature
  });
  return Uint8Array.from(copies.flat());
}

/** A log that only `key` can write to. It has no admin key, so nobody can ever edit or delete it. */
export const makeLog = (o, { memo, key }) =>
  transaction(o, () => bytes(24, [...text(1, memo), ...bytes(3, keyOf(key)), ...bytes(6, number(1, RENEW)), ...bytes(7, entity(o.payer))]));

export const writeTo = (o, { topic, message }) =>
  transaction(o, (id) => bytes(27, [...bytes(1, entity(topic)), ...text(2, message), ...bytes(3, [...bytes(1, id), ...number(2, 1), ...number(3, 1)])]));

/** Lets another account, such as a contract, take up to `amount` of the payer's tokens. */
export const allow = (o, { token, spender, amount }) =>
  transaction(o, () => bytes(48, bytes(3, [...bytes(1, entity(token)), ...bytes(2, entity(o.payer)), ...bytes(3, entity(spender)), ...number(4, amount)])));

/** Calls a contract. `data`: what `encode` in mine.js makes. */
export const callContract = (o, { contract, gas, data }) =>
  transaction(o, () => bytes(7, [...bytes(1, entity(contract)), ...number(2, gas), ...bytes(4, unhex(data.slice(2)))]));
