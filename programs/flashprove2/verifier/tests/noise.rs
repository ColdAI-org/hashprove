// Copyright 2026 Anthropic PBC
// SPDX-License-Identifier: Apache-2.0
use crate::field::F;
use crate::value::{Args, Val};

/// The sums are Lean's, from FV.Op.Noise.entryBy.
#[test]
fn agrees_with_lean() {
    let words = Vec::from_iter([64, 320, 300, 2, 1].into_iter().chain((0..65536).map(|i| i * 7919 % 20011)));
    for (temperature, sums) in [0, 313].into_iter().zip([[0, 1513, 8865948, 2646900, 0], [0, 40089575678, -99041705269, 90303472999, 0]]) {
        let prompt = vec![0, 1, 2, 3, 4294967295, 5, 6, 7, 8, temperature, 9, 9];
        let vector = Vec::from_iter((0..320).map(|v| F(v * v + 1)));
        let registers = [Val::Numbers(vec![3]), Val::Numbers(prompt), Val::Numbers(vec![17, 299, 200]), Val::Prime(vector), Val::Prime(vec![F(1)])];
        let out = super::times(Args { shared: &[], registers: &registers, which: &[0, 1, 2, 3, 4] }, &words);
        assert!((0..5).all(|i| out.fs()[32 + i].equals(F::of_i64(sums[i]))));
    }
}

#[test]
fn two_factors_agree_with_their_product() {
    let (high, low) = (Vec::from_iter((0..10).map(|h| F(u128::MAX / (h + 2)))), Vec::from_iter((0..32).map(|l| F(l * l * l + 5))));
    let product = Vec::from_iter((0..320).map(|v| high[v / 32] * low[v % 32]));
    for (temperature, vocabulary) in [(0, 300), (313, 300), (0, 320), (1, 320)] {
        let run = |high: &[F], low: &[F]| {
            let words = Vec::from_iter([64, 320, vocabulary, 1, low.len()].into_iter().chain((0..65536).map(|i| i * 7919 % 20011)));
            let (prompt, output) = (vec![0, 1, 2, 3, 4, 5, 6, 7, 8, temperature, 9], vec![0, 31, 32, 33, 288, vocabulary - 1]);
            let registers = [Val::Numbers(vec![0]), Val::Numbers(prompt), Val::Numbers(output), Val::Prime(high.to_vec()), Val::Prime(low.to_vec())];
            Vec::from_iter(super::times(Args { shared: &[], registers: &registers, which: &[0, 1, 2, 3, 4] }, &words).fs().iter().map(|x| x.value()))
        };
        assert_eq!(run(&high, &low), run(&product, &[F(1)]));
    }
}
