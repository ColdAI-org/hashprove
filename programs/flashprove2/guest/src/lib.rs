//! What the program states and how it checks it. docs/FLASHPROVE2.md fixes every byte. The steps around Anthropic's verifier
//! are those of its command line, `fv verify` (proved/bin/main.rs in FlashProve 0.20.0). Every refusal is a panic.
use fp2_format::{self as format, Digest, Reply};
use fv::files::{Batch, Client, Committed, Programs};
use fv::hash::plain;
use fv::reading::{Ending, Own, passes};

mod plans;

/// With this line every plan for batches begins. The checksum is that of the verifier's sources (verifier/check.sh).
const SOURCES: &str = "e53536e0349fe977feb68fba141edd2a6151630332629f05fcb509689ed36efb  sources";
/// The length in tokens up to which FlashProve's rule for one reply has bars.
const EDGE: usize = 1 << 18;
/// The seed that marks a piece of a longer text.
const PIECE: [u8; 32] = [0xff; 32];

/// Gives the public values for a private input. `next` gives the input's byte strings in this order:
/// the files plan, weights.program, safeguard.program and batch.program; the weights' commitment (32 bytes) with the files
/// proof, link and names; the same four for the safeguard; the batch's files proof and layout; the records of the opened
/// replies, one behind the other; and 32 random bytes for each filler. An empty link or layout stands for none.
pub fn run(mut next: impl FnMut() -> Vec<u8>) -> [u8; 128] {
    start("input");
    let plan = next();
    let programs = Programs { weights: next(), safeguard: next(), batch: next() };
    let weights = committed(&mut next);
    let safeguard = committed(&mut next);
    let (proof, layout, records, fillers) = (next(), next(), next(), next());
    end("input");

    start("file digests");
    let digest = plain(&plan);
    let (toy, rows) = check_plan(&hex(&digest), &plan, &programs);
    assert!(proof[..2] == [0; 2] && proof[34..66] == [0; 32], "this is no batch's proof");
    let places = if layout.is_empty() { [0; 32] } else { plain(&layout) };
    let model = format::model(&digest, &weights.id, &safeguard.id);
    let batch = format::batch(&model, &plain(&proof), &places);
    end("file digests");

    start("replies");
    let (mut clients, mut read, mut leaves) = (Vec::new(), Vec::new(), Vec::new());
    let (mut rest, mut last) = (&records[..], None);
    while !rest.is_empty() {
        let from = rest;
        let reply = Reply::read(&mut rest);
        assert!(last < Some(reply.slot), "the slots aren't ascending");
        last = Some(reply.slot);
        let client = client(&reply);
        assert!(reply.passed == passed(&reply, &client, rows), "a record is wrong about whether its reply passes");
        leaves.push(format::leaf(&from[..from.len() - rest.len()]));
        read.push((reply.passed, format::score(reply.class, reply.tokens.len() as u64)[0]));
        clients.push(client);
    }
    assert!(fillers.len() % 32 == 0, "a filler has 32 bytes");
    leaves.extend(fillers.chunks_exact(32).map(|x| format::filler(x.try_into().unwrap())));
    let public = format::public_values(format::verdict(toy, &read), &model, &batch, &format::root(leaves));
    end("replies");

    let layout = Some(layout).filter(|x| !x.is_empty());
    verify(programs, weights, safeguard, Batch { proof, layout, clients, veiled: Vec::new() });
    public
}

/// FlashProve's digest of a file.
pub fn file_digest(file: &[u8]) -> Digest {
    plain(file)
}

fn committed(next: &mut impl FnMut() -> Vec<u8>) -> Committed {
    let id = next().try_into().expect("a commitment has 32 bytes");
    Committed { id, proof: next(), link: Some(next()).filter(|x| !x.is_empty()), names: next() }
}

fn hex(digest: &Digest) -> String {
    digest.iter().map(|x| format!("{x:02x}")).collect()
}

/// Checks that the plan is on Anthropic's list, and that these are its programs. Whoever writes a plan of their own can have
/// anything accepted. Gives whether it is the toy's, and the plan's rows.
fn check_plan(digest: &str, plan: &[u8], programs: &Programs) -> (bool, usize) {
    let toy = digest == plans::TOY;
    assert!(toy || plans::PLANS.contains(&digest), "the plan isn't on Anthropic's list");
    let text = std::str::from_utf8(plan).expect("the plan isn't text");
    let mut lines = text.splitn(6, '\n');
    let mut line = || lines.next().expect("the plan is too short");
    assert!(line() == SOURCES, "the plan is of another kind, or for another verifier");
    for (name, program) in [("weights", &programs.weights), ("safeguard", &programs.safeguard), ("batch", &programs.batch)] {
        assert!(line() == format!("{}  {name}.program", hex(&plain(program))), "{name}.program isn't the plan's");
    }
    let rows = line().strip_suffix(" rows").and_then(|x| x.rsplit(' ').next()?.parse().ok()).expect("the plan names no rows");
    assert!(line().starts_with("build TOY ") == toy, "the plan's note and Anthropic's list differ on whether it is a toy's");
    (toy, rows)
}

/// The reply as the verifier takes it.
pub fn client(reply: &Reply) -> Client {
    assert!(reply.class < 42, "no such class of scores");
    assert!(reply.tokens.len() as u64 <= reply.limit, "a reply is longer than its limit");
    assert!(reply.receipt[1..5] == reply.slot.to_le_bytes(), "a receipt is of another slot");
    assert!(reply.receipt[165..185] == [0; 20], "a receipt's free bytes aren't zero");
    let seed = reply.seed.chunks_exact(4).map(|x| u32::from_le_bytes(x.try_into().unwrap()));
    Client {
        prompt: [reply.class].into_iter().chain(seed).chain([reply.temperature]).chain(reply.prompt.iter().copied()).collect(),
        output: reply.tokens.clone(),
        bits: reply.bits as usize,
        receipt: reply.receipt.clone(),
        opening: reply.opening.clone(),
    }
}

/// FlashProve's rule for one reply, under a plan with so many rows.
pub fn passed(reply: &Reply, client: &Client, rows: usize) -> bool {
    let own = Own {
        ending: ending(reply),
        limit: Some(reply.limit), // no reply is as long as NO_LIMIT
        cut: false,
        beyond: EDGE < rows || EDGE + 1 < reply.prompt.len() + reply.tokens.len(),
    };
    passes(client, own) && reply.seed != PIECE
}

/// How the reply ends, by the lists in the customer's request.
fn ending(reply: &Reply) -> Ending {
    let stops = |x: &u32| reply.stops.binary_search(x).is_ok();
    let closes = |x: &u32| reply.closed.binary_search(x).is_ok();
    match reply.tokens.split_last() {
        None => Ending::Wrong,
        Some((last, rest)) if closes(last) && !rest.is_empty() || rest.iter().any(|x| stops(x) || closes(x)) => Ending::Wrong,
        Some((last, _)) if stops(last) => Ending::Finished,
        Some((last, _)) if closes(last) => Ending::Closed,
        _ => Ending::Open,
    }
}

/// Anthropic's verifier. It refuses by a panic.
#[cfg(not(feature = "measure"))]
use fv::verifier::verify;

/// Its three steps, as in verifier/src/verifier.rs, one by one.
#[cfg(feature = "measure")]
fn verify(programs: Programs, weights: Committed, safeguard: Committed, given: Batch) {
    start("weights' one-time proof");
    let first = fv::once::check(&programs.weights, weights);
    end("weights' one-time proof");
    start("safeguard's one-time proof");
    let second = fv::once::check(&programs.safeguard, safeguard);
    end("safeguard's one-time proof");
    start("batch");
    fv::batch::check(&programs.batch, &first, &second, given);
    end("batch");
}

/// SP1's executor counts the cycles between such lines.
fn start(part: &str) {
    if cfg!(feature = "measure") {
        println!("cycle-tracker-report-start: {part}");
    }
}

fn end(part: &str) {
    if cfg!(feature = "measure") {
        println!("cycle-tracker-report-end: {part}");
    }
}

#[cfg(test)]
mod tests;
