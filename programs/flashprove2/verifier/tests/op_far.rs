// Copyright 2026 Anthropic PBC
// SPDX-License-Identifier: Apache-2.0
use super::*;

/// By bits, as KL.Gf.horner.
fn slow(a: u128, b: u128) -> u128 {
    (0..127).rev().fold(0, |x, k| (x << 1 & u128::MAX >> 1) ^ (x >> 126) * (1 << 63 | 1) ^ (b >> k & 1) * a)
}

#[test]
fn products_and_powers() {
    let words = Vec::from_iter((1..40u128).map(|i| i.wrapping_mul(0x9e37_79b9_7f4a_7c15_f39c_c060_5ced_c835)).chain([0, 1, u128::MAX])); // 2^128 over the golden ratio
    for (&a, &b) in words.iter().flat_map(|a| words.iter().map(move |b| (a, b))) {
        assert!(times::<_, _, G>(G::of(a), G::of(b)).number() == slow(a << 1 >> 1, b));
    }
    let (b, zero) = (Vec::from_iter(words.iter().map(|&word| L { word })), L { word: 0 });
    let short = [0, 1, 63, 64, 4095, 4096].map(|word| L { word });
    for c in [short, short.map(|x| zero.minus(x))] {
        for (i, y) in signed_products(&b, &c, b.len(), 3, 2).into_iter().enumerate() {
            assert!(y.number() == power::<_, _, G>(G::of(2), b[i / 3].times_plus(c[i % 6], zero).number()).number());
        }
    }
}
