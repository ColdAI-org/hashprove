// Copyright 2026 Anthropic PBC
// SPDX-License-Identifier: Apache-2.0
use crate::value::{Args, Val};

#[test]
fn conversions() {
    let bytes = Vec::from_iter((0..1024u32).map(|i| (i * i / 7 + i) as u8));
    let on = |code, v: Val, w: &[usize]| super::run(code, Args { shared: &[], registers: &[v], which: &[0] }, w);
    let of = |code, w: &[usize]| on(code, Val::Bytes(bytes.clone()), w);
    let number = |at: usize, n: usize| bytes[at..at + n].iter().rev().fold(0u128, |x, &b| x << 8 | b as u128);
    for width in [8, 16] {
        assert!(of(0, &[64, width]).fs().iter().map(|x| x.0).eq((0..64).map(|j| number(width * j, width))));
    }
    assert!(of(1, &[128]).es().iter().map(|x| x.bits()).eq((0..128).map(|j| number(8 * j, 8))));
    assert!(of(2, &[64]).es().iter().map(|x| x.bits()).eq((0..64).map(|j| number(16 * j, 16))));
    assert!(on(4, of(2, &[64]), &[64]).bytes() == bytes);
    let bit = |i: usize| (bytes[i / 8] >> (i % 8) & 1) as u128;
    let column = |j: usize| (0..128).map(|k| bit(4096 * (j / 32) + 32 * k + j % 32) << k).sum::<u128>();
    assert!(of(3, &[45]).es().iter().map(|x| x.bits()).eq((0..45).map(column)));
}
