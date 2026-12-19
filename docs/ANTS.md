# $ANTS

$ANTS is not affiliated with Anthropic, and it has nothing to do with Anthropic's stock, $ANT.

$ANTS is a token on Hedera for people who put FlashProve proofs on record in public. There is only one way to make new ones: show
a proof to a contract called the mine. This is called mining.

This page says what the contracts [AntsMine.sol](../contracts/AntsMine.sol) and [AntsVote.sol](../contracts/AntsVote.sol) do.
Nobody outside the project has audited them, and nobody can repair or stop them. [hashprove.dev/miners](https://hashprove.dev/miners)
shows the mine live, with its halving schedule and its votes.

## The token

| | |
|---|---|
| Name and symbol | ANTS |
| Maximum | 13,011,983, with 8 decimals |
| Before the first proof | none. Nobody gets any in advance, and that includes the project |
| Who can make more | only the mine, and only for proofs |
| Who can freeze, take back, pause or delete them | nobody. The token has no keys for that |

## How to mine

You need a proof bundle of your own ([how to make one](../README.md#for-ai-providers)) and a Hedera account with some HBAR. The
command `account` [makes one](TEXTS.md#make-an-account), and its key then signs by itself. To sign with another key, add
`--account NAME`.

**1. Open your model**, once, with any proof of it. This names the account that all its proofs will pay. It works before the
first day too.

```
npx hashprove mine open path/to/bundle.bin --public --network mainnet
```

**2. Mine a proof**, and each further one. The mine checks it and counts it for the day.

```
npx hashprove mine proof path/to/bundle.bin --public --network mainnet
```

**3. Collect** what you have earned, from the next midnight UTC on.

```
npx hashprove mine claim --network mainnet
```

Steps 1 and 2 make the whole bundle public, for good. Read
[what a public proof gives away](../PRIVACY.md#what-a-public-proof-gives-away) first.

- **Open a model before anybody else sees a proof of it.** A proof does not say whose it is. Whoever is the first to show the mine
  a proof of your model decides which account your proofs pay. Even a call that fails shows its proof to everybody.
- **The account stays.** It can only change if the project drops every program that the model was proven with. Then the next proof
  names the account anew. What you earned before stays yours.
- **Each proof counts once**, whoever sends it. The same reply can be proven again, and that is a new proof.
- **Only some verdicts count:** `YES` from FlashProve 0.16, and `YES` or `WITHIN LIMITS` from FlashProve 2.

| What | Commission for the project | Hedera's fee, about |
|---|---|---|
| open a model | none | $0.05 |
| mine a proof | $0.001, and 0.01% of the ANTS that it earns | $0.03 |
| claim | none | less than $0.01, plus $0.06 once if your account has to allow the token first. The tool does that for you |

You pay the dollars in HBAR. The 0.01% comes off when you claim. Without step 1, a model's first mined proof also opens it, for about
$0.05 in all.

## How much a proof earns

A quarter has 91 days. Each day of it has the same pot, and the pot halves every quarter.

| Quarter | Pot of one day | On offer by its end |
|---|---|---|
| 1 | 71,494.41 ANTS | 50% of the maximum |
| 2 | 35,747.21 ANTS | 75% |
| 3 | 17,873.60 ANTS | 87.5% |
| 4 | 8,936.80 ANTS | 93.75% |
| 5 | 4,468.40 ANTS | 96.875% |

All proofs of a day earn the same. Up to 1,000 proofs, each earns a thousandth of the pot: 71.49 ANTS in the first quarter. With
more than 1,000, they share the pot equally. What a day does not pay out is never made. So there may never be 13 million. After
about eight years nothing is left to share, and the mine takes no more proofs.

One in 10,000 of what a proof earns goes to the project's account, and all the rest to the miner. So the project gets ANTS only when
somebody mines, and never more than 1,301 in all.

## New versions need a vote

Each version of FlashProve needs its own checking program. The mine starts with a list of programs, and that list is the only thing
that can change. It changes in two ways.

**Adding a program takes two: the project and the holders.**

1. The project proposes a program, with a link to its source, its build and its audits. Only one account can do that, and it is
   fixed at the launch. One vote runs at a time.
2. Everybody who holds ANTS can vote with them: with HashPack at [hashprove.dev/miners](https://hashprove.dev/miners#votes), or with
   `mine vote no 100`. One ANTS is one vote. **You can vote yes for 12 days and no for 14.** So nobody can win with a late yes that the
   others do not see coming. You cannot take a vote back, but you can add more.
3. The contract keeps these ANTS until the vote is over. Then you get them back on the same page or with `mine unlock`, whichever way
   you voted.
4. The program is accepted if more ANTS say yes than no, and if the yes votes are at least a tenth of all ANTS that exist when the
   votes are counted.
5. It counts from 77 days after that. This leaves everybody time to look at it.

**Removing a broken program takes one.** If somebody could make false proofs for a program, they would earn more than everybody else
and could win every vote. So the project's account can drop a program at once. It cannot drop the last one that counts. A dropped
program can come back only by a new vote. What its proofs have earned stays.

`mine status` shows the list, a running vote and the mine's numbers, without a key.

## What nobody can change

The maximum, the pots, the commissions, the account that gets them, and the account that can propose. No vote can change them
either.
Nobody can stop the mine.

## What you should know before you mine

- **The mine cannot tell a useful reply from a useless one.** A proof about nonsense earns the same as any other. What it costs is
  the computing time for the proof.
- **It cannot tell how much work a proof was.** A FlashProve 2 proof about a batch of hundreds of replies earns the same as a proof
  about one reply. So does a proof of a small model.
- **It cannot tell when a proof was made.** Proofs from before the launch count too.
- **Checking proofs earns nothing.** A contract cannot see whether somebody really checked one.
- **A flaw in a checking program is a flaw in the mine.** If somebody can make false proofs, they can earn ANTS with them until the
  project drops the program. Those ANTS stay. If it is the only program that counts, nobody can drop it. Then false proofs earn
  ANTS until a better program is accepted, and those who make them can vote against it.
- **All programs rest on Succinct's SP1.** A flaw in SP1 would be in all of them, and no vote could repair it. There is
  [an open question about SP1](../SECURITY.md#what-nothing-stops).
- **The project can get its way if nobody votes against it.** With a tenth of all ANTS, it can accept its own proposal and then drop
  all other programs. If only the project could use the new one, it would mine alone, 13 weeks after the proposal at the earliest.
  A no needs no minimum: one ANTS more than the yes is enough. At the start, a few people will hold most ANTS, and the project may
  be one of them.
- **The account that proposes can be lost or stolen.** If its key is lost, the list stays as it is. A thief could drop all programs
  but one, and could propose others, but not accept them without enough ANTS.
- **Hedera [plans a rent](https://docs.hedera.com/evm/development/rent) for contracts.** The first 5 HBAR of the commissions stay in
  the mine for it. Nobody knows yet how long that will last. The contract for the votes starts with none, and anybody can send it
  some.

## If the project disappears

Mining, claiming and unlocking go on. They need nobody from the project. Nobody could propose new programs or drop broken ones any
more. The commissions would still go to the same account: anybody can send them there with `mine collect`, and nowhere else.
