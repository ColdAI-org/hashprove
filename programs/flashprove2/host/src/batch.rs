//! From a provider's files to the program's private input, and the files for the customers.
use crate::{Fail, hex, read, unhex};
use fp2_format::{self as format, Digest, NO_LIMIT, Reply};
use serde_json::{Value, json};
use std::collections::HashMap;
use std::path::Path;

/// What the program reads, in the order of fp2_program::run.
pub type Input = Vec<Vec<u8>>;

pub struct Opened {
    pub input: Input,
    pub replies: Vec<Reply>,
}

/// `programs` is the plan's folder, `ids` FlashProve's file with both commitments, `batch` the folder that a provider serves:
/// proof, receipts, perhaps layout, and keep/ with the two commit proofs, their names and perhaps links. `requests` has the
/// requests to open, a line of JSON each.
pub fn open(programs: &Path, ids: &Path, batch: &Path, requests: &[u8], fillers: impl FnOnce(usize) -> Result<Vec<u8>, Fail>) -> Result<Opened, Fail> {
    let plan = read(&programs.join("plan"))?;
    let ids: Value = serde_json::from_slice(&read(ids)?)?;
    let optional = |path: &Path| if path.exists() { read(path) } else { Ok(Vec::new()) };
    let mut input = vec![plan.clone()];
    for name in ["weights", "safeguard", "batch"] {
        input.push(read(&programs.join(format!("{name}.program")))?);
    }
    for name in ["weights", "safeguard"] {
        let keep = batch.join("keep");
        input.push(unhex(ids[name].as_str().ok_or(format!("the commitments lack {name}"))?)?);
        input.push(read(&keep.join(format!("{name}.proof")))?);
        input.push(optional(&keep.join(format!("{name}.link")))?);
        input.push(read(&keep.join(format!("{name}.names")))?);
    }
    input.push(read(&batch.join("proof"))?);
    input.push(optional(&batch.join("layout"))?);

    let (listed, rows) = terms(&plan)?;
    let sent = lines(&read(&batch.join("receipts"))?)?;
    let mut replies = Vec::new();
    for (i, request) in lines(requests)?.iter().enumerate() {
        let reply = reply(request, &sent, i, listed, rows).map_err(|e| format!("request {}: {e}", i + 1))?;
        replies.push(reply);
    }
    replies.sort_by_key(|x| x.slot);
    input.push(replies.iter().flat_map(Reply::record).collect());
    input.push(fillers(replies.len())?);
    Ok(Opened { input, replies })
}

/// The scores that a plan lists, as bits, and its rows: "<digest>  sealed, <bits> scores, <rows> rows".
fn terms(plan: &[u8]) -> Result<(u64, usize), Fail> {
    let words = std::str::from_utf8(plan)?.lines().nth(4).map(|x| x.rsplit(' ').take(4).collect::<Vec<_>>());
    match words.as_deref() {
        Some(["rows", rows, "scores,", listed]) => Ok((listed.parse()?, rows.parse()?)),
        _ => Err("the plan names no scores or rows".into()),
    }
}

fn lines(file: &[u8]) -> Result<Vec<Value>, Fail> {
    let lines = std::str::from_utf8(file)?.lines().filter(|x| !x.trim().is_empty());
    Ok(lines.map(serde_json::from_str).collect::<Result<_, _>>()?)
}

fn number(line: &Value, key: &str) -> Result<u64, Fail> {
    line[key].as_u64().ok_or_else(|| format!("{key} is no whole number").into())
}

fn small(line: &Value, key: &str) -> Result<u32, Fail> {
    Ok(number(line, key)?.try_into().map_err(|_| format!("{key} is too large"))?)
}

fn tokens(line: &Value, key: &str) -> Result<Vec<u32>, Fail> {
    let list = line[key].as_array().ok_or(format!("{key} is no list"))?;
    let token = |x: &Value| x.as_u64().and_then(|x| x.try_into().ok()).ok_or(format!("{key} has something else than tokens"));
    Ok(list.iter().map(token).collect::<Result<_, _>>()?)
}

fn bytes(line: &Value, key: &str) -> Result<Vec<u8>, Fail> {
    unhex(line[key].as_str().ok_or(format!("{key} is lacking"))?)
}

/// A request with its reply and what the provider sent for it. Without a number, it belongs to the receipt on its own line.
fn reply(request: &Value, sent: &[Value], i: usize, listed: u64, rows: usize) -> Result<Reply, Fail> {
    if let Some(key) = ["cut", "unlisted", "ending", "piece"].iter().find(|x| request.get(x).is_some()) {
        return Err(format!("it has the key {key}, for which a reply's leaf has no place").into());
    }
    if request["stops"].is_null() {
        return Err("it has no stops. FlashProve reads such a reply as cut short".into());
    }
    let by_number: HashMap<u64, &Value> = sent.iter().filter_map(|x| Some((x["number"].as_u64()?, x))).collect();
    let theirs = match &request["number"] {
        Value::Null => sent.get(i),
        _ => by_number.get(&number(request, "number")?).copied(),
    };
    let theirs = theirs.ok_or("it has no receipt")?;
    let sorted = |key| {
        let mut list = if request[key].is_null() { Vec::new() } else { tokens(request, key)? };
        list.sort();
        list.dedup();
        Ok::<_, Fail>(list)
    };
    let reply = tokens(request, "reply")?;
    let told = theirs["score"].as_array().ok_or("its receipt has no score")?.iter().map(Value::as_u64).collect::<Vec<_>>();
    let class = (0..42).find(|&c| listed >> c & 1 == 1 && told == format::score(c, reply.len() as u64).map(Some));
    let mut reply = Reply {
        slot: small(theirs, "number")?,
        class: class.ok_or("its score isn't one of the plan's")?,
        passed: false,
        bits: number(theirs, "bits")?,
        seed: bytes(request, "seed")?.try_into().map_err(|_| "seed doesn't have 32 bytes")?,
        temperature: small(request, "temperature")?,
        prompt: tokens(request, "prompt")?,
        tokens: reply,
        stops: sorted("stops")?,
        closed: sorted("closed")?,
        limit: if request["limit"].is_null() { NO_LIMIT } else { number(request, "limit")? },
        receipt: bytes(theirs, "receipt")?,
        opening: bytes(theirs, "opening")?,
    };
    if (reply.tokens.len() as u64) > reply.limit {
        return Err("its reply is longer than its limit".into());
    }
    if reply.receipt.len() < 185 {
        return Err("its receipt is too short".into());
    }
    reply.passed = fp2_program::passed(&reply, &fp2_program::client(&reply), rows);
    Ok(reply)
}

/// The tree's leaves: the replies, and behind them the fillers.
pub fn leaves(opened: &Opened) -> Vec<Digest> {
    let fillers = opened.input.last().unwrap().chunks_exact(32).map(|x| format::filler(x.try_into().unwrap()));
    opened.replies.iter().map(|x| format::leaf(&x.record())).chain(fillers).collect()
}

/// The file for each customer, by slot.
pub fn files(opened: &Opened) -> Vec<(u32, Value)> {
    let paths = format::paths(leaves(opened));
    let plan = fp2_program::file_digest(&opened.input[0]);
    let file = |(index, (reply, path)): (usize, (&Reply, &Vec<Digest>))| {
        let file = json!({
            "hashprove": "flashprove2-reply-v1",
            "plan": hex(&plan),
            "weights": hex(&opened.input[4]),
            "safeguard": hex(&opened.input[8]),
            "index": index,
            "path": path.iter().map(|x| hex(x)).collect::<Vec<_>>(),
            "class": reply.class,
            "passed": reply.passed,
            "bits": reply.bits,
            "receipt": hex(&reply.receipt),
            "opening": hex(&reply.opening),
        });
        (reply.slot, file)
    };
    opened.replies.iter().zip(&paths).enumerate().map(file).collect()
}
