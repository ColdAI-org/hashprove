// Copyright 2026 Anthropic PBC
// SPDX-License-Identifier: Apache-2.0
#[test]
fn two_slots_of_three_spans() {
    let bytes = Vec::from_iter([0u32, 0, 2, 0, 1, 1].into_iter().flat_map(u32::to_le_bytes));
    let e = super::checked(&bytes, 6, 3, &[0, 0, 1]);
    let ones = |depth| Vec::from_iter(super::table(&e, 3, depth).chunks(3).map(|row| row.iter().position(|x| x.value() == 1).unwrap()));
    assert_eq!(ones(false), [0, 0, 2, 0, 1, 1]);
    assert_eq!(ones(true), [0, 1, 0, 0, 0, 1]);
}
