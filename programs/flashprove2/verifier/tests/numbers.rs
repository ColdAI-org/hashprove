// Copyright 2026 Anthropic PBC
// SPDX-License-Identifier: Apache-2.0
#[test]
fn reads_lean_digits() {
    // [0, 191, 192, 12288, 2 ^ 64 - 1].flatMap digits, behind their count
    let code = [5, 0, 191, 193, 0, 193, 192, 0, 197, 213, 213, 213, 213, 213, 213, 213, 213, 213, 63];
    assert_eq!(super::list(&code, 0), (vec![0, 191, 192, 12288, usize::MAX], code.len()));
}

/// Two calls of one text, whose step reads an entry of its own result.
#[test]
fn tasks_share_a_text() {
    use crate::{field::F, value::Val};
    let part = [1, 0, 12, 0, 4, 1, 2, 2, 2, 0, 1, 193, 213, 65, 2, 0, 1, 1, 0];
    let task = [4, 1, 2, 12, 0, 3, 2, 0, 1, 6, 1, 0, 1, 3, 0, 1, 1, 0];
    let code = [&[4, 2, 2, 1, 37, 2, 2, 3, 0][..], &part, &task, &[3, 0, 5, 10, 4, 19, 0, 2, 1, 4, 19, 0, 3, 2]].concat();
    let out = crate::machine::run(&code, vec![Val::Prime(vec![F(3)]), Val::Prime(vec![F(5)])]);
    assert!(out.iter().flat_map(|v| v.fs()).map(|x| x.value()).eq([9, 27, 25, 125]));
}
