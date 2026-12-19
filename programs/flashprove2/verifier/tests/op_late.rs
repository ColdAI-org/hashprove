// Copyright 2026 Anthropic PBC
// SPDX-License-Identifier: Apache-2.0
use super::{Args, F, P, Val, run};

#[test]
fn each_instruction() {
    let q = (1 << 125) + 27;
    let mut registers = vec![Val::Prime(vec![F((1 << 126) + q - 1)]), Val::Prime(vec![F(3), F(P - 2), F(0), F(P + 5)]), Val::Bytes(vec![0b1010_0000, 1])];
    let mut go = |code, which: &[usize], w: &[usize]| {
        let v = run(code, Args { shared: &[], registers: &registers, which }, w);
        let n = v.rs(q).len();
        registers.push(v);
        let lifted = run(6, Args { shared: &[], registers: &registers, which: &[3, registers.len() - 1] }, &[n, 0]);
        Vec::from_iter(lifted.fs().iter().map(|x| x.value()))
    };
    assert_eq!(go(8, &[0], &[]), []);
    assert_eq!(go(5, &[3, 1], &[4, 1, 1]), [3, q - 2, 0, 5]);
    assert_eq!(go(5, &[3, 1], &[2, 2, 2]), [q + 3 - (2 << 64), 5 << 64]);
    assert_eq!(go(0, &[3], &[7, 0, usize::MAX, usize::MAX]), [7, u128::MAX % q]);
    assert_eq!(go(1, &[3, 4, 4], &[2, 1, 5, 1, 0, 0, 4, 0, 1, 1]), [0, 38]);
    assert_eq!(go(1, &[3, 4, 4, 4], &[2, 2, 5, 0, 1, 0, 2, 1, 0, 1, 0, 1, 3]), [q - 6, 9]);
    assert_eq!(go(2, &[3, 4, 4], &[1, 1, 0, 0, 3, 0, 1]), [q - 12, 15]);
    assert_eq!(go(3, &[3, 4], &[2, 0, 1, 3, 0]), [30, q - 10]);
    assert_eq!(go(4, &[3, 2], &[5, 5]), [1, 0, 1, 1, 0]);
    go(11, &[3, 1], &[4]);
    go(12, &[3], &[]);
    assert_eq!(go(1, &[3, 13, 12], &[4, 1, 5, 0, 1, 0, 4, 1, 0, 1]), [3, q - 2, 0, 5]);
    assert_eq!(go(1, &[3, 13, 13], &[1, 1, 1, 0, 0, 1]), [1]);
    assert_eq!(go(7, &[3], &[]), [(q + 1) / 2]);
}
