// $ANTS from the outside: prove that a mine keeps its promises before anything is signed for it, and read its state.
import { AbiCoder, Contract, Interface, ZeroAddress, formatUnits, getAddress, getCreateAddress, isAddress } from "ethers";
import { isContractKey, sameContract, verifyDeployment } from "./contracts.js";
import { read } from "./hedera.js";
import { artifact } from "./verify.js";
import { isEntityId, reject, stop } from "./util.js";

export const MAX_SUPPLY = 13_011_983n * 10n ** 8n;
const DAY = 86_400;
const LAST_WORD = 2 * DAY; // the end of a vote, when only no counts. So nobody wins one at the last moment
const RESERVE = 5n * 10n ** 8n; // tinybars of the commissions that stay in the mine

const contract = (name) => (chain, address) => new Contract(address, artifact(name).abi, chain.signer ?? chain.provider);
export const antsMine = contract("AntsMine");
export const antsVote = contract("AntsVote");

/** An amount the way people read it: 71,494.41208791 */
export function ants(units) {
  const [whole, part] = formatUnits(units, 8).split(".");
  return BigInt(whole).toLocaleString("en-US") + (part === "0" ? "" : `.${part}`);
}

/** What the mine was created with, from the creation code that the mirror node keeps. */
async function termsOf(net, address) {
  const { abi, bytecode } = artifact("AntsMine");
  const made = String((await read(net, `/api/v1/contracts/${address}`, (c) => [c.bytecode]))?.bytecode).toLowerCase();
  if (!made.startsWith(bytecode)) reject(`${address} is not an $ANTS mine of this package`);
  try {
    const t = AbiCoder.defaultAbiCoder().decode(new Interface(abi).deploy.inputs, "0x" + made.slice(bytecode.length));
    const [hashProve, versions, proposer, opensAt, wallet, memo] = t;
    return { hashProve, versions: versions.map((v) => [...v]), proposer, opensAt: Number(opensAt), wallet, memo };
  } catch {
    return reject(`the mine at ${address} was created with terms that make no sense`);
  }
}

// What the mine's constructor talks to, for working out its code here: the token service answers that it made the
// token, the token that it takes the vote as a holder, and whoever is paid or proposes exists.
const word = (address) => address.slice(2).toLowerCase().padStart(64, "0");
const standIns = ({ wallet, proposer }, token) => ({
  "0x0000000000000000000000000000000000000167": `0x60165f527f${word(token)}60205260405ff3`,
  [token]: "0x60165f5260205ff3",
  [wallet]: "0x00",
  ...(proposer !== ZeroAddress && { [proposer]: "0x00" }),
});

/**
 * Proves the promises of $ANTS from the chain: the mine and its votes are this package's code and began empty, nobody
 * can delete them, and the token has no key but the mine's.
 */
export async function verifyMine(chain, address) {
  const { net, provider } = chain;
  const terms = await termsOf(net, address);
  const { hashProve, opensAt, memo } = terms;
  await verifyDeployment(chain, hashProve);
  const token = await antsMine(chain, address).token();
  const vote = getCreateAddress({ from: address, nonce: 1 });
  const { id } = await sameContract(chain, "AntsMine", address, Object.values(terms), {
    existing: { [hashProve]: await provider.getCode(hashProve), ...standIns(terms, token) },
    time: opensAt,
    made: [vote],
  });

  const tokenId = `0.0.${BigInt(token)}`;
  const all = ({ modified_timestamp, total_supply, ...rest }) => rest; // these two change while people mine
  const t = (await read(net, `/api/v1/tokens/${tokenId}`, all)) ?? stop(`the mirror node does not know the token ${tokenId} yet: try again`);
  const promised =
    t.type === "FUNGIBLE_COMMON" &&
    t.symbol === "ANTS" &&
    t.decimals === "8" &&
    t.supply_type === "FINITE" &&
    t.max_supply === String(MAX_SUPPLY) &&
    t.initial_supply === "0" &&
    t.treasury_account_id === id &&
    t.memo === memo &&
    !t.deleted &&
    !t.freeze_default &&
    !t.custom_fees?.fixed_fees?.length &&
    !t.custom_fees?.fractional_fees?.length;
  if (!promised) reject(`the token ${tokenId} is not the $ANTS that the mine's code describes`);
  if (!isContractKey(t.supply_key, id)) reject(`somebody besides the mine can mint ${tokenId}`);
  for (const key of ["admin", "fee_schedule", "freeze", "kyc", "metadata", "pause", "wipe"]) {
    if (t[`${key}_key`] !== null) reject(`the token ${tokenId} has a ${key} key`);
  }
  return { mine: getAddress(address), id, vote, ...terms, token: tokenId, tokenAddress: token, minted: BigInt(t.total_supply) };
}

/** What is going on at a mine that `verifyMine` has checked, and what `account` has earned and locked there. */
export async function mineState(chain, at, account) {
  const mine = antsMine(chain, at.mine);
  const vote = antsVote(chain, at.vote);
  const { timestamp: now } = await chain.provider.getBlock("latest");
  const [commission, weibars, versions, votes] = await Promise.all([
    mine.commission(),
    chain.provider.getBalance(at.mine),
    vote.versions(),
    vote.votes(),
  ]);
  const tinybars = weibars / 10n ** 10n;
  const state = {
    now,
    commission,
    waiting: tinybars > RESERVE ? tinybars - RESERVE : 0n, // commissions that anybody can send to the wallet
    cut: 0n, // and ANTS that are the wallet's
    versions: versions.map((v) => ({ program: v.program.slice(2), verdicts: Number(v.verdicts), from: Number(v.from) })),
    votes: votes.map((v, id) => {
      const { closed, passed, yes, no, about } = v;
      const endsAt = Number(v.endsAt);
      const question = { program: v.program.slice(2), verdicts: Number(v.verdicts), about };
      return { id, ...question, yesUntil: endsAt - LAST_WORD, endsAt, closed, passed, yes, no };
    }),
    open: now >= at.opensAt,
  };
  if (account) {
    const locked = await Promise.all(state.votes.map((v) => vote.locked(v.id, account)));
    state.votes.forEach((v, i) => (v.locked = locked[i]));
  }
  if (!state.open) return state;
  const day = BigInt(Math.floor((now - at.opensAt) / DAY));
  const [pot, reward, proofs, wallet, earned] = await Promise.all([
    mine.pot(day),
    mine.reward(day),
    mine.proofsOn(day),
    mine.earned(at.wallet),
    account && mine.earned(account),
  ]);
  const ends = at.opensAt + (Number(day) + 1) * DAY;
  const today = { day: Number(day), ends, pot, reward, proofs: Number(proofs), cut: wallet.ready };
  return { ...state, ...today, ...(account && { ready: earned.ready, shares: Number(earned.shares) }) };
}

/**
 * The address of an account that a contract can pay: it must exist, and take money without signing for it.
 *
 * @param o.filled it must hold some HBAR too. A new mine refuses an empty account, which looks to a contract like none at all.
 *        Hedera's simulation does not show that, as it lends every account some HBAR
 */
export async function payable(net, text, { filled = false } = {}) {
  if (!isEntityId(text) && !isAddress(text)) stop(`not an account: ${text}. It looks like 0.0.12345, or like 0x… with 40 digits`);
  const about = (a) => [a.evm_address, a.deleted, a.receiver_sig_required];
  const account = await read(net, `/api/v1/accounts/${text}?transactions=false`, about);
  if (!account?.evm_address || account.deleted) stop(`${net.name} has no account ${text}: send it some HBAR first`);
  if (account.receiver_sig_required) stop(`${text} must sign for everything it receives, so the mine cannot pay it`);
  if (filled && !(account.balance?.balance > 0)) stop(`${text} holds no HBAR yet, and a new mine takes no empty account: send it 1 HBAR first`);
  return getAddress(account.evm_address);
}

/** What wallets and explorers show for the token, in the format of HIP-405. */
export const tokenDescription = (picture) =>
  JSON.stringify({
    description:
      "$ANTS reward AI replies that are proven on Hedera. Nobody got any in advance: each one is mined with a FlashProve " +
      "proof that passes HashProve. At most 13,011,983 can ever exist, and the reward halves every quarter. Their holders " +
      "vote on which new versions of FlashProve count. $ANTS is not affiliated with Anthropic, and it has nothing to do " +
      "with Anthropic's stock, $ANT.",
    creator: "HashProve",
    lightLogo: picture,
    lightLogoType: "image/svg+xml",
    darkLogo: picture,
    darkLogoType: "image/svg+xml",
    website: "https://hashprove.dev",
  });
