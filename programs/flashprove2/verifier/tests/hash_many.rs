// Copyright 2026 Anthropic PBC
// SPDX-License-Identifier: Apache-2.0
use super::*;
use crate::hash::blake;

#[test]
fn as_one_by_one() {
    let x = Vec::from_iter((0..8000usize).map(|i| [64, 255, 44, i * 7, i / 3][i * i / 7 % 5] as u8));
    for (size, extra) in (0..280).flat_map(|size| [0, 1, 39, 140].map(|extra| (size, extra))) {
        for n in [0, 1, 8, 19] {
            let each = (0..n).map(|i| blake(&[&x[i * (size + 3)..][..size], &x[5 + i * extra..][..extra]].concat()));
            assert_eq!(many(&x, size + 3, size, &x[5..][..n * extra], extra, n), Vec::from_iter(each));
        }
    }
    for size in 1..300 {
        assert_eq!(runs(&x[..11 * size], size), Vec::from_iter(x.chunks(size).take(11).map(blake)));
    }
}
