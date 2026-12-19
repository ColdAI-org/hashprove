// Copyright 2026 Anthropic PBC
// SPDX-License-Identifier: Apache-2.0
use crate::field::F;

#[test]
fn digits_spell_the_number() {
    let same = |a: F, width, signed, odd, want: &[i128]| {
        let got = super::digits(&[F(7), a], 2, width, want.len(), signed, odd);
        assert!(got[want.len()..].iter().zip(want).all(|(g, &w)| g.equals(F::of_i128(w))));
    };
    same(F(0x0003_ffff_0001), 16, false, false, &[1, 0xffff, 3, 0]);
    same(F::of_i128(-2), 32, false, false, &[0xffff_fffe, 0xffff_ffff, 0xffff_ffff, 0xffff_ffff, 0xffff_ffff]);
    same(F::of_i128(-5), 64, true, false, &[-5, 0, 0, 0, 0, 0, 0]);
    same(F(3 << 63), 64, true, false, &[-(1 << 63), 2, 0]);
    same(F((3 << 125) + 6), 32, false, true, &[7, 0, 0, 1 << 29]);
}
