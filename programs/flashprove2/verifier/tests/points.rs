// Copyright 2026 Anthropic PBC
// SPDX-License-Identifier: Apache-2.0
use super::{Args, F, Val, run};

#[test]
fn points_are_powers_at_reversed_places() {
    let places = Vec::from_iter((0..5000usize).map(|i| i.wrapping_mul(0x9e3779b97f4a7c15) >> (20 + i % 40))); // 2^64 over the golden ratio
    let registers = [Val::Numbers(places.clone())];
    let at = |field| run(Args { shared: &[], registers: &registers, which: &[0] }, &[field, places.len(), 3 << 33]);
    let (prime, binary) = (at(0), at(1));
    let root = F(3).pow((1 << 96) - 9);
    for (s, i) in places.iter().map(|i| i % (3 << 33)).enumerate() {
        assert!(prime.fs()[s].equals(F(3).pow(i as u128 >> 32) * root.pow((i as u32).reverse_bits() as u128)));
        assert!(binary.es()[s].equals(crate::ext_table::point(i as u64)));
    }
}
