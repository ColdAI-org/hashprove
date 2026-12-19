//! The toy that FlashProve 0.20.0 has in examples/stored, as the program's private input, and the input with one thing
//! changed at a time. The environment variable FLASHPROVE names a folder with that release.
#![allow(dead_code)] // each of the tests that share this file uses a part of it
use fp2_format::Reply;
use serde_json::Value;
use std::path::{Path, PathBuf};

pub type Input = Vec<Vec<u8>>;

/// The input's byte strings, in their order.
pub const PARTS: [&str; 16] = [
    "plan",
    "weights.program",
    "safeguard.program",
    "batch.program",
    "weights",
    "weights.proof",
    "weights.link",
    "weights.names",
    "safeguard",
    "safeguard.proof",
    "safeguard.link",
    "safeguard.names",
    "proof",
    "layout",
    "replies",
    "fillers",
];

/// From second.py, for `toy()`.
pub const MODEL: &str = "de923a27a5e11deb5ba46b8c70b871f5d0991a8e7ec98f3c3d0878372447fc63";
pub const BATCH: &str = "416731aa8f12b0ab37f93af26b972fc5a9f7cebe9ce6d6aaf9efc778ca4267f0";
pub const ROOT: &str = "9bf5b1bc654d4a4a9e739d50629982b61650aca5a7c75072ba46b3b632819063";

pub fn at(part: &str) -> usize {
    PARTS.iter().position(|x| *x == part).unwrap()
}

pub fn release() -> PathBuf {
    std::env::var("FLASHPROVE").expect("FLASHPROVE has to name a folder with FlashProve 0.20.0").into()
}

pub fn read(path: impl AsRef<Path>) -> Vec<u8> {
    std::fs::read(&path).unwrap_or_else(|e| panic!("{}: {e}", path.as_ref().display()))
}

fn unhex(text: &Value) -> Vec<u8> {
    let text = text.as_str().unwrap();
    (0..text.len()).step_by(2).map(|i| u8::from_str_radix(&text[i..i + 2], 16).unwrap()).collect()
}

pub fn reply() -> Reply {
    let sent: Value = serde_json::from_slice(&read(release().join("examples/stored/given/receipts"))).unwrap();
    Reply {
        slot: 0,
        class: 0,
        passed: true,
        bits: sent["bits"].as_u64().unwrap(),
        seed: [0x11; 32],
        temperature: 0,
        prompt: vec![5, 7, 9],
        tokens: vec![0; 4],
        stops: vec![1],
        closed: vec![],
        limit: 4,
        receipt: unhex(&sent["receipt"]),
        opening: unhex(&sent["opening"]),
    }
}

/// The input for the toy's only reply and three fillers.
pub fn toy() -> Input {
    let (release, stored) = (release(), release().join("examples/stored"));
    let programs = std::fs::read_dir(release.join("proved/stored")).unwrap().map(|x| x.unwrap().path());
    let programs = programs.into_iter().find(|x| x.join("plan").exists()).expect("the release has no toy");
    let ids: Value = serde_json::from_slice(&read(stored.join("ids"))).unwrap();
    let part = |part: &str| match part {
        "plan" | "weights.program" | "safeguard.program" | "batch.program" => read(programs.join(part)),
        "weights" | "safeguard" => unhex(&ids[part]),
        "weights.link" | "safeguard.link" | "layout" => vec![],
        "proof" => read(stored.join("given/proof")),
        "replies" => reply().record(),
        "fillers" => [[0; 32], [1; 32], [2; 32]].concat(),
        _ => read(stored.join("given/keep").join(part)),
    };
    PARTS.map(part).into()
}

/// Inputs that differ from the toy's in one thing and have to be refused: what was changed, the input, and the message, or
/// nothing where the refusal is the verifier's own.
pub fn spoilt() -> Vec<(String, Input, &'static str)> {
    let mut all = Vec::new();
    let mut case = |what: &str, change: &dyn Fn(&mut Input), why: &'static str| {
        let mut input = toy();
        change(&mut input);
        all.push((what.into(), input, why));
    };

    // One byte of each file. The note is the plan's last line.
    let flip = |part: &'static str, place: fn(usize) -> usize| {
        move |x: &mut Input| {
            let file = &mut x[at(part)];
            let place = place(file.len());
            file[place] ^= 1;
        }
    };
    case("a byte of the plan's note", &flip("plan", |n| n - 2), "the plan isn't on Anthropic's list");
    case("a byte of the plan's first line", &flip("plan", |_| 0), "the plan isn't on Anthropic's list");
    case("a byte of weights.program", &flip("weights.program", |n| n / 2), "weights.program isn't the plan's");
    case("a byte of safeguard.program", &flip("safeguard.program", |n| n / 2), "safeguard.program isn't the plan's");
    case("a byte of batch.program", &flip("batch.program", |n| n / 2), "batch.program isn't the plan's");
    case("a byte of the weights' commitment", &flip("weights", |_| 31), "");
    case("a byte of the safeguard's commitment", &flip("safeguard", |_| 31), "");
    case("a byte of weights.proof", &flip("weights.proof", |n| n / 2), "");
    case("a byte of safeguard.proof", &flip("safeguard.proof", |n| n / 2), "");
    case("a byte of weights.names", &flip("weights.names", |n| n - 1), "");
    case("a byte of safeguard.names", &flip("safeguard.names", |n| n - 1), "");
    case("a byte of the batch's proof", &flip("proof", |n| n / 2), "");
    case("the last byte of the batch's proof", &flip("proof", |n| n - 1), "");
    case("a byte of the batch's proof that the verifier doesn't read", &flip("proof", |_| 40), "this is no batch's proof");

    // Files that this plan doesn't have, or that are left out.
    for part in ["weights.link", "safeguard.link", "layout"] {
        case(&format!("a {part} where there is none"), &|x| x[at(part)] = vec![1], "");
    }
    case("a byte behind the batch's proof", &|x| x[at("proof")].push(0), "");
    case("the programs for weights and safeguard exchanged", &|x| x.swap(1, 2), "weights.program isn't the plan's");

    // The reply, and what stands beside it.
    let with = |change: fn(&mut Reply)| {
        move |x: &mut Input| {
            let mut reply = reply();
            change(&mut reply);
            x[at("replies")] = reply.record();
        }
    };
    case("another reply", &with(|r| r.tokens[3] = 2), "");
    case("another prompt", &with(|r| r.prompt[2] = 8), "");
    case("another seed", &with(|r| r.seed[0] = 0), "");
    case("another temperature", &with(|r| r.temperature = 1), "");
    case("another class of scores", &with(|r| r.class = 7), "");
    case("a class that doesn't exist", &with(|r| r.class = 42), "no such class of scores");
    case("other bits", &with(|r| r.bits ^= 1), "");
    case("another slot", &with(|r| r.slot = 1), "a receipt is of another slot");
    case("another slot, also in the receipt", &with(|r| (r.slot, r.receipt[1]) = (1, 1)), "");
    case("a byte of the receipt", &with(|r| r.receipt[20] ^= 1), "");
    case("a byte of the receipt that the verifier doesn't read", &with(|r| r.receipt[170] = 1), "a receipt's free bytes aren't zero");
    case("a byte of the opening", &with(|r| *r.opening.last_mut().unwrap() ^= 1), "");
    case("a reply that passes, said not to", &with(|r| r.passed = false), "a record is wrong");
    case("a reply cut short, said to pass", &with(|r| r.limit = 5), "a record is wrong");
    case("a reply longer than its limit", &with(|r| r.limit = 3), "a reply is longer than its limit");
    case("stops that aren't sorted", &with(|r| r.stops = vec![2, 1]), "aren't ascending");
    case("a stop given twice", &with(|r| r.stops = vec![1, 1]), "aren't ascending");
    case("closed tokens that aren't sorted", &with(|r| r.closed = vec![3, 2]), "aren't ascending");
    case("the same reply twice", &|x| x[at("replies")] = reply().record().repeat(2), "the slots aren't ascending");
    case("no reply", &|x| x[at("replies")].clear(), "no reply is opened");
    case("a byte behind the replies", &|x| x[at("replies")].push(0), "a reply's record is too short");
    case("three leaves", &|x| x[at("fillers")].truncate(64), "a tree has a power of two");
    case("a filler of 31 bytes", &|x| x[at("fillers")].truncate(95), "a filler has 32 bytes");
    all
}
