// Copyright 2026 Anthropic PBC
// SPDX-License-Identifier: Apache-2.0
use crate::field::F;

#[test]
fn inverses_agree() {
    for n in 0..5 {
        let a = super::listed(n, |i| F(u128::MAX / (i as u128 + 1)));
        assert!(super::inverses(&a).iter().map(|x| x.value()).eq(a.iter().map(|x| x.inverse().value())));
    }
}
