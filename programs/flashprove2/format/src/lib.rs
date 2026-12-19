//! The bytes of docs/FLASHPROVE2.md: model, batch, replies, tree and public values. The program and the tool beside it share
//! this crate. It refuses by a panic, as the program does.
use sha2::{Digest as _, Sha256};

pub type Digest = [u8; 32];

/// The most leaves that a tree may have.
pub const MOST_LEAVES: usize = 1 << 20;
/// What stands for "no limit" on a reply's length.
pub const NO_LIMIT: u64 = u64::MAX;

fn hash(parts: &[&[u8]]) -> Digest {
    let mut h = Sha256::new();
    for part in parts {
        h.update(part);
    }
    h.finalize().into()
}

/// The arguments are the digest F of the file `plan`, and the two commitments that FlashProve calls id and gid.
pub fn model(plan: &Digest, weights: &Digest, safeguard: &Digest) -> Digest {
    hash(&[b"HashProve/flashprove2-model/v1\0", plan, weights, safeguard])
}

/// `proof` is F of the batch's proof file, and `places` is F of its layout, or zeros without one or with an empty one.
pub fn batch(model: &Digest, proof: &Digest, places: &Digest) -> Digest {
    hash(&[b"HashProve/flashprove2-batch/v1\0", model, proof, places])
}

/// G, K and E of a class, for a reply of m tokens.
pub fn score(class: u32, m: u64) -> [u64; 3] {
    let class = class as usize;
    let each = [0, 4, 8, 16, 32, 64, 2816][class % 7];
    let most = [0, 1 + m / 1024, m][class / 7 % 3];
    [(2816 * m).min((m + 128) * each), m.min(most), (class / 21 % 2) as u64]
}

/// One opened reply: the customer's request, the reply, and what the provider says and shows about it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Reply {
    pub slot: u32,
    pub class: u32,
    pub passed: bool,
    pub bits: u64,
    pub seed: [u8; 32],
    pub temperature: u32,
    pub prompt: Vec<u32>,
    pub tokens: Vec<u32>,
    /// Tokens that stop a reply, ascending, none twice.
    pub stops: Vec<u32>,
    /// Likewise, tokens that close a channel.
    pub closed: Vec<u32>,
    pub limit: u64,
    pub receipt: Vec<u8>,
    pub opening: Vec<u8>,
}

/// Cuts n bytes off the front.
fn cut<'a>(from: &mut &'a [u8], n: usize) -> &'a [u8] {
    let (front, rest) = from.split_at_checked(n).expect("a reply's record is too short");
    *from = rest;
    front
}

fn cut_u32(from: &mut &[u8]) -> u32 {
    u32::from_le_bytes(cut(from, 4).try_into().unwrap())
}

fn cut_u64(from: &mut &[u8]) -> u64 {
    u64::from_le_bytes(cut(from, 8).try_into().unwrap())
}

fn cut_list(from: &mut &[u8]) -> Vec<u32> {
    let n = cut_u32(from) as usize;
    cut(from, 4 * n).chunks_exact(4).map(|x| u32::from_le_bytes(x.try_into().unwrap())).collect()
}

fn cut_bytes(from: &mut &[u8]) -> Vec<u8> {
    let n = cut_u32(from) as usize;
    cut(from, n).to_vec()
}

fn length(n: usize) -> [u8; 4] {
    u32::try_from(n).expect("a list is too long").to_le_bytes()
}

fn put_list(to: &mut Vec<u8>, list: &[u32]) {
    to.extend(length(list.len()));
    to.extend(list.iter().flat_map(|x| x.to_le_bytes()));
}

fn put_bytes(to: &mut Vec<u8>, bytes: &[u8]) {
    to.extend(length(bytes.len()));
    to.extend(bytes);
}

fn ascending(list: &[u32]) -> bool {
    list.windows(2).all(|x| x[0] < x[1])
}

impl Reply {
    /// The record: what the leaf hashes behind its label. Records also are how replies get into the program.
    pub fn record(&self) -> Vec<u8> {
        let mut to = Vec::new();
        to.extend(self.slot.to_le_bytes());
        to.extend(self.class.to_le_bytes());
        to.push(self.passed as u8);
        to.extend(self.bits.to_le_bytes());
        to.extend(self.seed);
        to.extend(self.temperature.to_le_bytes());
        for list in [&self.prompt, &self.tokens, &self.stops, &self.closed] {
            put_list(&mut to, list);
        }
        to.extend(self.limit.to_le_bytes());
        put_bytes(&mut to, &self.receipt);
        put_bytes(&mut to, &self.opening);
        to
    }

    /// Reads the record at the front of these bytes and moves them on behind it. A reply has one record only: whatever
    /// this reads, `record` writes again byte for byte.
    pub fn read(from: &mut &[u8]) -> Reply {
        let reply = Reply {
            slot: cut_u32(from),
            class: cut_u32(from),
            passed: match cut(from, 1)[0] {
                0 => false,
                1 => true,
                _ => panic!("a record's flag is neither 0 nor 1"),
            },
            bits: cut_u64(from),
            seed: cut(from, 32).try_into().unwrap(),
            temperature: cut_u32(from),
            prompt: cut_list(from),
            tokens: cut_list(from),
            stops: cut_list(from),
            closed: cut_list(from),
            limit: cut_u64(from),
            receipt: cut_bytes(from),
            opening: cut_bytes(from),
        };
        assert!(ascending(&reply.stops) && ascending(&reply.closed), "the stops or the closed tokens aren't ascending");
        reply
    }
}

pub fn leaf(record: &[u8]) -> Digest {
    hash(&[b"\0HashProve/flashprove2-reply/v1\0", record])
}

/// Hides how many replies were opened, as far as a power of two can.
pub fn filler(random: &[u8; 32]) -> Digest {
    hash(&[b"\0HashProve/flashprove2-filler/v1\0", random])
}

fn node(left: &Digest, right: &Digest) -> Digest {
    hash(&[&[1], left, right])
}

/// The layers of the tree from the leaves up to the root.
fn layers(leaves: Vec<Digest>) -> Vec<Vec<Digest>> {
    let n = leaves.len();
    assert!(n.is_power_of_two() && n <= MOST_LEAVES, "a tree has a power of two of leaves, at most 2^20");
    let mut all = vec![leaves];
    while all[all.len() - 1].len() > 1 {
        let next = all[all.len() - 1].chunks_exact(2).map(|x| node(&x[0], &x[1])).collect();
        all.push(next);
    }
    all
}

pub fn root(leaves: Vec<Digest>) -> Digest {
    layers(leaves).pop().unwrap()[0]
}

/// The path of each leaf: the hashes beside its way to the root, from the bottom.
pub fn paths(leaves: Vec<Digest>) -> Vec<Vec<Digest>> {
    let n = leaves.len();
    let mut layers = layers(leaves);
    layers.pop();
    (0..n).map(|i| layers.iter().enumerate().map(|(k, layer)| layer[i >> k ^ 1]).collect()).collect()
}

/// The root that a leaf at this place leads to.
pub fn climb(leaf: Digest, index: usize, path: &[Digest]) -> Digest {
    assert!(path.len() <= 20 && index >> path.len() == 0, "no such place in the tree");
    path.iter().enumerate().fold(leaf, |x, (k, beside)| if index >> k & 1 == 0 { node(&x, beside) } else { node(beside, &x) })
}

pub const YES: u8 = 1;
pub const WITHIN_LIMITS: u8 = 2;
pub const NO: u8 = 3;
pub const NOT_A_VERIFICATION: u8 = 4;

/// For each opened reply, whether it passes FlashProve's rule for a single reply, and its G.
pub fn verdict(toy: bool, replies: &[(bool, u64)]) -> u8 {
    assert!(!replies.is_empty(), "no reply is opened");
    if toy {
        NOT_A_VERIFICATION
    } else if !replies.iter().all(|x| x.0) {
        NO
    } else if replies.iter().all(|x| x.1 == 0) {
        YES
    } else {
        WITHIN_LIMITS
    }
}

pub fn public_values(verdict: u8, model: &Digest, batch: &Digest, root: &Digest) -> [u8; 128] {
    let mut out = [0; 128];
    out[..8].copy_from_slice(b"FPV1\0\x01\0\0");
    out[8] = verdict;
    out[16..48].copy_from_slice(model);
    out[48..80].copy_from_slice(batch);
    out[80..112].copy_from_slice(root);
    out
}

#[cfg(test)]
mod tests;
