// Everything that changes at launch, and nothing else. Change it here, run `npm run build`, and every page, both
// llms files and the structured data follow. While a value says "not yet", the pages say so too.
import { existsSync, readFileSync } from "node:fs";

/** `hashprove deploy` and `hashprove mine launch` write down here what they have put on Hedera's main network. */
const record = new URL("../deployments/mainnet.json", import.meta.url);
const live = existsSync(record) ? JSON.parse(readFileSync(record, "utf8")) : {};

export default {
  url: "https://hashprove.dev",

  // Who runs HashProve and how to reach them: { who: "Name", mail: "hello@example.com" }. The privacy page needs it.
  // null: nobody has filled it in yet, and the page shows a gap there.
  contact: { who: "ColdAI LLC", mail: "shayan@coldai.org" },

  // The npm package. While false, every command on the site is marked "From launch".
  npm: true,

  // The public source code. null: not public yet.
  github: "https://github.com/ColdAI-org/hashprove",

  // An audit by somebody else: { by: "Name", report: "https://..." }. null: not audited.
  audit: null,

  // What nobody has tried so far. The list of known limits says it. Take out what you have tried, and write null when nothing is left.
  untried: "Voting with a real HashPack, and this website in Firefox, on Windows and on every kind of phone",

  // Where people report a flaw in private: a page, or an address such as "mailto:security@example.com". null: there is none yet.
  security: "https://github.com/ColdAI-org/hashprove/security/advisories/new",

  // Google's Search Console looks for this on the home page, to see that the website is ours. It is no secret, and it has to stay. null: none.
  google: "EYeqv0bd_-LEQZC7-Omu6BxHt9Ss5WYPHBAUavzuI04",

  // The number under which WalletConnect knows this website (32 digits and letters, no secret). It carries the messages between
  // /seal and HashPack, and it is free: README.md has the steps. null: not there yet, and /seal says "From launch".
  walletconnect: "41340266da42c3a16db94b8362ce4d19",

  // The HashProve contract on Hedera's main network (0x...). It comes by itself, and is null until the contract is there.
  contract: live.contracts?.HashProve?.address ?? null,

  // The first proof that this contract has checked, by its time on Hedera. HashScan has a page for it. null: none yet.
  firstProof: "1797685979.890440655",

  // $ANTS. `contract` (0x...) and `token` (0.0.12345) come by themselves too, after a launch that came to its end, and so do
  // the next three. The other numbers are those of ../contracts/AntsMine.sol, and `npm test` compares the two.
  ants: {
    contract: (live.token && live.contracts.AntsMine.address) ?? null,
    token: live.token ?? null,
    vote: live.vote ?? null, // the contract of the votes (0x...), and its number (0.0.12345)
    voteId: live.voteId ?? null,
    opensAt: live.opensAt ?? null, // when the first day begins, in seconds since 1970
    maxSupply: 13_011_983,
    quarterDays: 91,
    fullDay: 1_000, // so many proofs earn the whole pot of a day
    commission: 0.001, // dollars for each mined proof, to the project
    cut: 0.01, // and percent of the $ANTS that it earns
  },
};
