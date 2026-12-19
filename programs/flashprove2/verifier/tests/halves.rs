// Copyright 2026 Anthropic PBC
// SPDX-License-Identifier: Apache-2.0
use super::{E, F, halve, raise};

#[test]
fn bit_by_bit_gives_the_whole_tables() {
    let r = [E::of(3), E::of(5 << 70), E::of(u128::MAX / 7)];
    for eq in 0..2 {
        let weight = |j: usize, b: usize| if j >> b & 1 == 1 { r[b] } else { [E::one(), E::one() - r[b]][eq] };
        let whole = Vec::from_iter((0..8).map(|j| weight(j, 0) * weight(j, 1) * weight(j, 2)));
        let table = (0..3).rev().fold(vec![E::one()], |t, b| halve(&(), &t, &r, &[1, t.len(), 0, 0, b, 1, eq]));
        assert!(table.iter().map(|x| x.bits()).eq(whole.iter().map(|x| x.bits())));
    }
}

#[test]
fn rows_and_powers() {
    let values = |t: Vec<F>| Vec::from_iter(t.iter().map(|x| x.value()));
    assert_eq!(values(halve(&(), &[F(9), F(2), F(9), F(3)], &[F(5), F(7)], &[2, 1, 1, 2, 0, 1, 0])), [2, 10, 3, 21]);
    assert_eq!(values(raise(&(), &[F(9), F(2), F(3)], &[2, 1, 1, 2, 0])), [6, 12]);
    assert_eq!(values(raise(&(), &[F(2)], &[1, 0, 0, 5, 1])), [F(2).pow(5 + (1 << 64)).value()]);
}
