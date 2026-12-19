// Copyright 2026 Anthropic PBC
// SPDX-License-Identifier: Apache-2.0
use super::*;
use crate::hash::blake;

/// The expected values are those of FV/Op/Step.lean.
#[test]
fn steps_agree_with_lean() {
    let leaves = Vec::from_iter(0..64u8);
    let root = blake(&[blake(&leaves[32..]), blake(&leaves[..32])].concat());
    let p = &[&[1, 2, 3][..], &root, &[4, 5], &[9, 0, 0, 0, 0, 0, 0, 0], &[6], &leaves].concat();
    let t = commit(p, &send(p, 3, &Transcript { state: crate::transcript::start(b"batch", &[7]), from: 0, pos: 0, got: vec![] }));
    assert_eq!(t.got, root);
    let t = send(p, 1, &send(p, 1, &t));
    assert!((0..24u64).filter(|n| worked(&flushed(p, &t), &n.to_le_bytes(), 3)).eq([9, 12, 18]));
    assert!(!(4096..4200u64).chain([(1 << 41) - 1]).any(|n| worked(&flushed(p, &t), &n.to_le_bytes(), 3)));
    assert!(!worked(&flushed(p, &t), &((1u64 << 41) - 1).to_le_bytes(), 32));
    let t = draw(p, &work(p, 3, &t));
    assert_eq!(t.got[..4], [67, 241, 98, 194]);
    let t = query(p, &Shape { leaves: 2, leaf_length: 32, rule: crate::tree_leaves::Rule::Whole, fours: false }, &root, &[0, 1, 0], 2, &send(p, 1, &t));
    assert_eq!((&t.state[..4], t.pos, t.got), (&[0, 124, 212, 200][..], 110, vec![32, 33, 0, 1, 32, 33]));
}

#[test]
fn turns_are_their_steps() {
    use crate::value::{Args, Val};
    let (p, first) = (&Vec::from_iter(0..48u8), Transcript { state: [7; 32], from: 0, pos: 0, got: vec![1] });
    let seed = draw(p, &send(p, 32, &first));
    let (last, all) = (send(p, 16, &seed), turns(p, &[64, 1, 32], &first));
    assert_eq!((all.state, all.from, all.pos, &all.got), (last.state, 32, 48, &[&p[..32], &seed.got, &p[32..]].concat()));
    let registers = [Val::Bytes(all.got), Val::Bytes(seed.got), Val::Bytes(p.clone())];
    let run = |group, code, r, w: &[usize]| crate::dispatch::run(group, code, Args { shared: &[], registers: &registers, which: &[r] }, w);
    let values = |v: Val| Vec::from_iter(v.fs().iter().map(|x| x.value()));
    let sent = values(run(3, 0, 2, &[3, 16]));
    assert_eq!(values(run(4, 12, 0, &[64, 2, 0, 1, 2, 3, 32, 1, 0])), [&sent[..2], &values(run(4, 1, 1, &[0, 2])), &values(run(4, 8, 1, &[0, 3])), &sent[2..]].concat());
    assert_eq!(run(3, 7, 0, &[32, 32]).bytes(), registers[1].bytes());
    assert!(run(8, 46, 0, &[3]).ls().iter().map(|x| x.word).eq(0..3));
}
