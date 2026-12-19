// Copyright 2026 Anthropic PBC
// SPDX-License-Identifier: Apache-2.0
use super::*;

/// The classes that pass, for a finished reply of n tokens.
fn classes(n: usize) -> Vec<u32> {
    let own = Own { ending: Ending::Finished, limit: None, cut: false, beyond: false };
    let client = |class| Client { prompt: vec![class, 0, 0, 0, 0, 0, 0, 0, 0, 256, 1], output: vec![7; n], bits: 0, receipt: vec![], opening: vec![] };
    (0..42).filter(|&class| passes(&client(class), own)).collect()
}

#[test]
fn only_low_classes_pass() {
    assert_eq!(classes(1), [0, 7, 14, 21, 28, 35]);
    assert_eq!(classes(10), [0, 7, 14, 21, 22, 28, 29, 35, 36]);
    assert!(classes(100).into_iter().eq((0..42).filter(|c| c % 7 == 0 || c % 7 < 6 && *c >= 21)));
}
