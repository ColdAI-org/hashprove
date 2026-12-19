// Copyright 2026 Anthropic PBC
// SPDX-License-Identifier: Apache-2.0
use super::*;

fn plainly<S, P, C, T: Scalar<S, P, C>>(m: &C, out: &mut [T], t: &[T], bytes: &[u8], width: usize, p: [usize; 4], loops: &[[usize; 5]]) {
    if let Some((l, rest)) = loops.split_first() {
        return (0..l[0]).for_each(|i| plainly(m, out, t, bytes, width, [0, 1, 2, 3].map(|k| p[k] + i * l[k + 1]), rest));
    }
    let b = [T::of(m, 1), t[p[2]], t[p[2] + 3 * (bytes[p[3]] as usize % 16)]][width - 2];
    out[p[0]] = T::times_plus(m, t[p[1]], b, out[p[0]]);
}

#[test]
fn nests_are_their_plain_sums() {
    let mut seed = 1u128;
    let mut word = || { seed = seed.wrapping_mul(0x9e3779b97f4a7c15f39cc0605cedc835).wrapping_add(1); seed }; // 2^128 over the golden ratio
    let words = Vec::from_iter((0..300).map(|i| if i % 3 == 0 { u128::MAX } else { word() }));
    let (f, e) = (Vec::from_iter(words.iter().map(|&x| F(x))), Vec::from_iter(words.iter().map(|&x| E::of(x))));
    let bytes = Vec::from_iter(words.iter().map(|x| (x >> 100) as u8));
    let registers = [Val::Prime(f.clone()), Val::Binary(e.clone()), Val::Bytes(bytes.clone())];
    let mut under = |n: usize| (word() >> 64) as usize % n;
    for _ in 0..2000 {
        let (mut w, mut which, mut fs, mut es) = (vec![100, 3], [vec![], vec![]], [F(0); 100], [E::zero(); 100]);
        for _ in 0..3 {
            let (width, n) = (2 + under(3), under(7));
            let inner = if n > 2 && width > 2 { under(n - 1) } else { 0 };
            let loops = Vec::from_iter((0..n).map(|j| [1 + under(4), if j + inner < n { under(3) } else { 0 }, under(3), under(3), under(3)]));
            let p = [0; 4].map(|_| under(9));
            w.push(width - 2 + 4 * n + 256 * inner);
            w.extend(&[3, 15][..width / 4 * 2]);
            w.extend(&p[..width]);
            loops.iter().for_each(|l| w.extend(&l[..=width]));
            (0..2).for_each(|r| which[r].extend(&[r, r, 2][..width - 1]));
            plainly(&(), &mut fs, &f, &bytes, width, p, &loops);
            plainly(&(), &mut es, &e, &bytes, width, p, &loops);
        }
        let go = |r: usize| run(2 + r, Args { shared: &[], registers: &registers, which: &which[r] }, &w);
        assert!(go(0).fs().iter().map(|x| x.value()).eq(fs.map(F::value)));
        assert!(go(1).es().iter().map(|x| x.bits()).eq(es.map(E::bits)));
    }
    assert!(run(1, Args { shared: &[], registers: &[], which: &[] }, &[1, 2, 3, 4]).es().iter().map(|x| x.bits()).eq([1 | 2 << 64, 3 | 4 << 64]));
}
