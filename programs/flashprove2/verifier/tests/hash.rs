// Copyright 2026 Anthropic PBC
// SPDX-License-Identifier: Apache-2.0
use super::*;

fn pattern(n: usize) -> Vec<u8> { (0..n).map(|i| (i * 7 + i / 251) as u8).collect() }
fn sum(all: impl Iterator<Item = Digest>) -> String { blake(&Vec::from_iter(all.flatten())).map(|x| format!("{x:02x}")).concat() }

/// The sums here are from #eval of the same expressions with KL.Hash.blake.
#[test]
fn all_lengths_as_in_lean() {
    let all = (0..400).map(pattern).flat_map(|x| [blake(&x), blake(&[&x[..], &[64]].concat()), plain(&x), tagged(&x, 9)]);
    assert_eq!(sum(all), "10a521df8d3bab66e6dd8a73ecad491b246b55a26f4d6068a967895bd1e3e4a3");
}

#[test]
fn last_numbers_as_in_lean() {
    let all = (0..9).map(|bits| blake(&[&pattern(32)[..], &((512u64 << bits) - 1).to_le_bytes(), &[44]].concat()));
    assert_eq!(sum(all), "98fbe87f0f861aba44e4cff7eac545df481ab2271e3194faa89fffb5dd790c09");
}

#[test]
fn pieces() {
    let x = pattern(1024);
    for size in 1..400 {
        let mut s = Hasher::new();
        x.chunks(size).for_each(|piece| s.update(piece));
        assert_eq!(s.finish(), blake(&x));
    }
}
