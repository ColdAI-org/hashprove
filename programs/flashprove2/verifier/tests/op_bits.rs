// Copyright 2026 Anthropic PBC
// SPDX-License-Identifier: Apache-2.0
use super::{Args, E, F, Val, run};

#[test]
fn against_plain_sums() {
    let data = crate::hash_coins::strings(&[7; 32], 0, 600);
    let table = Vec::from_iter((0..3000u128).map(|i| F(i.wrapping_mul(0x9e3779b97f4a7c15f39cc0605cedc835)))); // 2^128 over the golden ratio
    let registers = [Val::Bytes(data.clone()), Val::Prime(table.clone())];
    let go = |code, w: &[usize]| run(code, Args { shared: &[], registers: &registers, which: &[0, 1] }, w);
    let set = |k: usize| data[k / 8] >> (k % 8) & 1 == 1;
    for (rows, len) in [(1, 1), (5, 37), (300, 16)] {
        let got = go(0, &[3, 41, rows, len]);
        for i in 0..rows {
            let want = (0..8 * len).filter(|b| set(8 * (3 + 41 * i) + b)).fold(F(0), |s, b| s + table[b]);
            assert_eq!(got.fs()[i].value(), want.value());
        }
        for size in [3, 4, 8, 32, 64] {
            let got = go(1, &[3, 41, rows, len, size, 9]);
            for i in 0..rows {
                let want = (0..len).fold(F(0), |s, k| s + table[9 + size * k + data[3 + 41 * i + k] as usize % size]);
                assert_eq!(got.fs()[i].value(), want.value());
            }
        }
    }
    let (a, b) = (go(2, &[5, 100]), go(3, &[5, 100]));
    assert!((0..100).all(|i| a.fs()[i].value() == set(5 + i) as u128 && b.es()[i].equals(E::count(set(5 + i) as u64))));
}
