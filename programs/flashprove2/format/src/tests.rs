//! The expected digests come from second.py, which knows the page but not this crate.
use super::*;
use std::panic::{UnwindSafe, catch_unwind};

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|x| format!("{x:02x}")).collect()
}

fn refuses(work: impl FnOnce() + UnwindSafe) -> bool {
    catch_unwind(work).is_err()
}

fn reply() -> Reply {
    Reply {
        slot: 42,
        class: 22,
        passed: false,
        bits: (1 << 40) + 1,
        seed: [7; 32],
        temperature: 256,
        prompt: vec![5, 7, 9],
        tokens: vec![8, 2],
        stops: vec![2, 3],
        closed: vec![4],
        limit: NO_LIMIT,
        receipt: vec![0, 42, 0, 0, 0, 0xaa, 0xbb],
        opening: vec![0xcc],
    }
}

fn leaves(n: u8) -> Vec<Digest> {
    (0..n).map(|i| [i; 32]).collect()
}

#[test]
fn models_and_batches() {
    let m = model(&[1; 32], &[2; 32], &[3; 32]);
    assert_eq!(hex(&m), "a72c78d3d85ed2f90b3e2b2accfe5a66047fe3b8dc1424600720e7c1705e13a2");
    let b = batch(&[4; 32], &[5; 32], &[0; 32]);
    assert_eq!(hex(&b), "10fcf0209306235c5d9cd851e6cd1f1530977345e995c8fbc187e4b71e2fe905");
}

#[test]
fn scores_are_flashproves() {
    let expected = [
        ((0, 4), [0, 0, 0]),
        ((5, 4), [8448, 0, 0]),
        ((6, 1000), [2816000, 0, 0]),
        ((8, 1023), [4604, 1, 0]),
        ((15, 1024), [4608, 1024, 0]),
        ((20, 2048), [5767168, 2048, 0]),
        ((41, 3), [8448, 3, 1]),
    ];
    for ((class, m), all) in expected {
        assert_eq!(score(class, m), all, "class {class}, {m} tokens");
    }
}

#[test]
fn leaves_and_fillers() {
    assert_eq!(hex(&leaf(&reply().record())), "60b4dec8f4edd9bdc5282e2b17a8583be1e2a89e69d2714085c52c17595efac3");
    assert_eq!(hex(&filler(&[6; 32])), "885bec9a740e3b1f316678a76c7ece0dcec1bee28df5296f7601493f1fb4ffff");
}

#[test]
fn every_field_is_in_the_leaf() {
    let changes: [fn(&mut Reply); 13] = [
        |r| r.slot ^= 1,
        |r| r.class ^= 1,
        |r| r.passed = true,
        |r| r.bits ^= 1,
        |r| r.seed[31] ^= 1,
        |r| r.temperature ^= 1,
        |r| r.prompt.push(0),
        |r| r.tokens.push(0),
        |r| r.stops.push(9),
        |r| r.closed.push(9),
        |r| r.limit -= 1,
        |r| r.receipt.push(0),
        |r| r.opening.push(0),
    ];
    let mut seen = vec![leaf(&reply().record())];
    for change in changes {
        let mut other = reply();
        change(&mut other);
        seen.push(leaf(&other.record()));
    }
    seen.sort();
    seen.dedup();
    assert_eq!(seen.len(), 14);
}

#[test]
fn records_are_read_as_written() {
    let mut short = reply();
    (short.slot, short.passed, short.limit) = (43, true, 0);
    (short.prompt, short.stops, short.closed, short.opening) = (vec![], vec![], vec![], vec![]);
    let both = [reply().record(), short.record()].concat();
    let mut rest = &both[..];
    assert_eq!(Reply::read(&mut rest), reply());
    assert_eq!(rest, short.record());
    assert_eq!(Reply::read(&mut rest), short);
    assert!(rest.is_empty());
}

#[test]
fn bad_records_are_refused() {
    let record = reply().record();
    for n in 0..record.len() {
        assert!(refuses(|| _ = Reply::read(&mut &record[..n])), "{n} bytes");
    }
    let mut flag = record.clone();
    flag[8] = 2;
    assert!(refuses(|| _ = Reply::read(&mut &flag[..])));
    for list in [vec![3, 2], vec![2, 2]] {
        let (stops, closed) = (Reply { stops: list.clone(), ..reply() }, Reply { closed: list, ..reply() });
        assert!(refuses(|| _ = Reply::read(&mut &stops.record()[..])));
        assert!(refuses(|| _ = Reply::read(&mut &closed.record()[..])));
    }
}

#[test]
fn roots_and_paths() {
    let roots = [
        (1, "0000000000000000000000000000000000000000000000000000000000000000"),
        (2, "2ad82c3a51e8ed6418cb5bf267c5f9e521b99f7ab4fce657f460a8f1a3e87b2e"),
        (4, "7df4cd3800f48106f989386081fec6ad3675ccbd3d1e9f3f4d1cf392f9995bfd"),
        (8, "8681b7bf312fc3b0265e44ded0bbd8fc74d88e13dfed134199fcb2d7d6f6cdc2"),
    ];
    for (n, expected) in roots {
        let top = root(leaves(n));
        assert_eq!(hex(&top), expected);
        for (i, path) in paths(leaves(n)).iter().enumerate() {
            assert_eq!(path.len(), n.ilog2() as usize);
            assert_eq!(climb([i as u8; 32], i, path), top, "leaf {i} of {n}");
        }
    }
}

#[test]
fn bad_trees_and_places_are_refused() {
    for n in [0, 3, 5, 6, 7, 9] {
        assert!(refuses(|| _ = root(leaves(n))), "{n} leaves");
    }
    assert!(!refuses(|| _ = root(vec![[0; 32]; MOST_LEAVES])));
    assert!(refuses(|| _ = root(vec![[0; 32]; 2 * MOST_LEAVES])));
    let path = &paths(leaves(4))[1];
    assert!(refuses(|| _ = climb([1; 32], 4, path)));
    assert!(refuses(|| _ = climb([1; 32], 0, &[[0; 32]; 21])));
}

#[test]
fn verdicts() {
    let (exact, close, failed) = ((true, 0), (true, 4608), (false, 0));
    assert_eq!(verdict(false, &[exact, exact]), YES);
    assert_eq!(verdict(false, &[exact, close]), WITHIN_LIMITS);
    assert_eq!(verdict(false, &[close]), WITHIN_LIMITS);
    assert_eq!(verdict(false, &[failed]), NO);
    assert_eq!(verdict(false, &[exact, close, failed]), NO);
    for replies in [&[exact][..], &[close], &[failed], &[exact, close, failed]] {
        assert_eq!(verdict(true, replies), NOT_A_VERIFICATION);
    }
    assert!(refuses(|| _ = verdict(false, &[])));
    assert!(refuses(|| _ = verdict(true, &[])));
}

#[test]
fn public_values_are_laid_out() {
    let all = public_values(WITHIN_LIMITS, &[1; 32], &[2; 32], &[3; 32]);
    let expected = ["4650563100010000", "02", &"00".repeat(7), &"01".repeat(32), &"02".repeat(32), &"03".repeat(32), &"00".repeat(16)];
    assert_eq!(hex(&all), expected.concat());
    for (n, v) in [(1, YES), (2, WITHIN_LIMITS), (3, NO), (4, NOT_A_VERIFICATION)] {
        assert_eq!(v, n);
    }
}
