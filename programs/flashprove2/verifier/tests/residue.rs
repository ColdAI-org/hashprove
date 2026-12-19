// Copyright 2026 Anthropic PBC
// SPDX-License-Identifier: Apache-2.0
use super::*;

/// By doubling.
fn product(a: u128, b: u128, q: u128) -> u128 {
    (0..128).rfold(0, |x, i| (2 * x + (b >> i & 1) * (a % q)) % q)
}

#[test]
fn agrees_with_plain_arithmetic() {
    let mut seed = 1u128;
    let mut next = move || {
        seed = seed.wrapping_mul(0x9e3779b97f4a7c15f39cc0605cedc835).wrapping_add(1).rotate_left(61); // 2^128 over the golden ratio
        seed
    };
    for round in 0..3000 {
        let q = [3, (1 << 126) - 1, (1 << 125) + 27].get(round).copied().unwrap_or(next() >> (2 + round % 3 * 40) | 3);
        let m = Modulus::new(q);
        for (a, b, c) in [(next(), next(), next()), (0, next(), 0), (q - 1, q - 1, q - 1), (u128::MAX, q, 1)] {
            let (x, y, z, ab) = (m.of(a), m.of(b), m.of(c), product(a, b, q));
            let total = (0..100).fold(begin(z), |t, _| m.more(t, x, y));
            let cases = [(x, a), (m.plus(x, y), a % q + b % q), (m.minus(x, y), a % q + q - b % q), (m.times_plus(x, y, z), ab + c % q),
                (m.scaled(&m.prepare(x, round), y, z), ab + c % q), (m.finish(total), product(ab, 100, q) + c % q), (m.pow(x, 0), 1), (m.pow(x, 3), product(product(a, a, q), a, q))];
            for (ours, plain) in cases {
                assert!(ours.0 < q && m.value(ours) == plain % q);
            }
        }
    }
    let m = Modulus::new((1 << 125) + 27);
    assert!(m.value(m.pow(m.of(5), m.q - 1)) == 1);
}
