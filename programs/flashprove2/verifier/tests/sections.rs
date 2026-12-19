// Copyright 2026 Anthropic PBC
// SPDX-License-Identifier: Apache-2.0
#[test]
fn finds_each_section() {
    let file = [2, 7, 8, 0, 1, 9];
    assert_eq!([0, 1, 2].map(|k| super::section(&file, k)), [&[7u8, 8][..], &[], &[9]]);
}
