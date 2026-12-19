// Copyright 2026 Anthropic PBC
// SPDX-License-Identifier: Apache-2.0
use super::*;

/// The values are those of Lean's Request.own, G and K.
#[test]
fn as_in_lean() {
    let leaf = |class, seed, key| {
        let prompt = [&[class][..], &[seed; 8], &[200, 5, 6, 7]].concat();
        Vec::from_iter((0..9).map(|t| entry(&prompt, &[8, 9], 3, 1, key, t)))
    };
    let rows = [[5, 6, 7, 8, 9, 0, 0, 0, 0], [6, 7, 8, 9, 0, 0, 0, 0, 0], [0, 0, 1, 1, 0, 0, 0, 0, 0], [0, 0, 0, 1, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 3, 0]];
    for key in 0..5 {
        assert_eq!(leaf(33, 4294967295, key), rows[key]);
    }
    assert_eq!(leaf(3, 4294967294, 4), [0, 0, 0, 0, 0, 0, 0, 1, 0]);
    let scores = [(0, 0), (4632, 0), (2900480, 0), (9264, 2), (74112, 2), (2900480, 2), (18528, 1030), (2900480, 1030)];
    assert_eq!([0, 1, 6, 9, 12, 13, 17, 41].map(|c| (gaps(c, 1030), clipped(c, 1030))), scores);
}
