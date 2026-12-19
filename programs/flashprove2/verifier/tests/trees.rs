// Copyright 2026 Anthropic PBC
// SPDX-License-Identifier: Apache-2.0
//! A prover written straight from Lean's definitions.
use super::*;
use crate::hash::{blake, tagged};

fn leaf(rule: Rule, place: usize, column: &[u8]) -> Digest {
    let (salt, content) = column.split_at(salt_length(rule));
    match rule {
        Rule::Whole => blake(content),
        Rule::Salted(tree, padded) => {
            let padding = vec![0; if padded { content.len().next_multiple_of(64) - content.len() } else { 0 }];
            tagged(&[content, &padding, salt, &(place as u32).to_le_bytes(), &[tree, (place >> 32) as u8]].concat(), 1)
        }
        Rule::Parts(count) => {
            let n = content.len() / count;
            let parts = (0..count).map(|i| &content[n * i..][..n]);
            let all = Vec::from_iter(parts.flat_map(|x| if n == 128 { blake(x) } else { tagged(x, 16) }));
            if count == 8 { blake(&all) } else { tagged(&all, 18) }
        }
    }
}

fn noise(seed: &mut u64) -> usize {
    *seed += 1;
    (crate::byte_io::take_word(&blake(&seed.to_le_bytes()), 0) >> 24) as usize
}

/// Appends an opening with random contents and neighbours. Gives the root and where each place's content begins.
fn prove(proof: &mut Vec<u8>, shape: &Shape, all: &[usize], seed: &mut u64) -> (Digest, Vec<usize>) {
    let mut more = |n: usize| {
        proof.extend((0..n).map(|_| noise(seed) as u8));
        (proof[proof.len() - n..].to_vec(), proof.len())
    };
    let (mut known, mut starts) = (vec![], std::collections::HashMap::new());
    for (_, &place) in all.iter().enumerate().filter(|(q, place)| !all[q + 1..].contains(place)) {
        let (column, end) = more(salt_length(shape.rule) + shape.leaf_length);
        starts.insert(place, end - shape.leaf_length);
        known.push((place, leaf(shape.rule, place, &column)));
    }
    let (mut width, mut k) = (shape.leaves, if in_fours(shape) { 4 } else { 2 });
    while width > 1 {
        let (places, mut above) = (Vec::from_iter(known.iter().map(|x| x.0)), vec![]);
        places.iter().for_each(|p| if !above.contains(&(p / k)) { above.push(p / k) });
        let near = if k == 2 { Vec::from_iter(places.iter().map(|p| p ^ 1)) } else { above.iter().flat_map(|i| 4 * i..4 * i + 4).collect() };
        known.extend(near.into_iter().filter(|p| *p < width && !places.contains(p)).map(|p| (p, more(32).0.try_into().unwrap())));
        let node = |p| known.iter().find(|x| x.0 == p).unwrap().1;
        let parent = |i| if k * i + 1 < width { blake(&Vec::from_iter((k * i..k * i + k).flat_map(node))) } else { node(k * i) };
        (known, width, k) = (above.into_iter().map(|i| (i, parent(i))).collect(), width.div_ceil(k), 2);
    }
    (known[0].1, all.iter().map(|place| starts[place]).collect())
}

#[test]
fn every_kind_of_tree_opens() {
    let mut seed = 1;
    for rule in [Rule::Whole, Rule::Salted(3, false), Rule::Salted(2, true), Rule::Parts(2), Rule::Parts(4), Rule::Parts(8)] {
        for leaves in [1, 2, 3, 4, 7, 12, 100, 2304, 12582912, (1 << 35) - 4] {
            for (leaf_length, t) in [(0, 2), (3, 1), (16, 40), (41, 9), (100, 3), (256, 17), (512, 8), (1024, 70)] {
                for fours in [false, true] {
                    let (shape, mut proof) = (Shape { leaves, leaf_length, rule, fours }, vec![0; 5]);
                    let all = Vec::from_iter((0..t).map(|q| if q == 1 { leaves - 1 } else { noise(&mut seed) % leaves }));
                    let (root, starts) = prove(&mut proof, &shape, &all, &mut seed);
                    assert_eq!(query(&proof, 5, &shape, &root, &all), (starts, proof.len()));
                }
            }
        }
    }
}
