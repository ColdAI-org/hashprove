// Copyright 2026 Anthropic PBC
// SPDX-License-Identifier: Apache-2.0
use super::*;

/// The sum is from #eval with KL.Hash.drawn.
#[test]
fn as_in_lean() {
    let (seed, from) = (std::array::from_fn(|i| (i * 7) as u8), (1 << 32) - 5);
    let all = strings(&seed, from, 43);
    assert_eq!(crate::hash::blake(&all).map(|x| format!("{x:02x}")).concat(), "8867b891583f20aaff8cc50228abdb5b12338b6966761ff63332caeef8b1ada1");
    assert_eq!(all, Vec::from_iter((from..from + 43).flat_map(|i| string(&seed, i))));
    (0..43).for_each(|n| assert_eq!(strings(&seed, from, n), all[..32 * n]));
}
