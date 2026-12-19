// Copyright 2026 Anthropic PBC
// SPDX-License-Identifier: Apache-2.0
use crate::value::{Args, Val};

fn run(code: usize, w: &[usize]) -> Val {
    super::run(code, Args { shared: &[], registers: &[Val::Bytes(Vec::from_iter(0..32))], which: &[0] }, w)
}

/// The numbers are those of KL's coinOf, extWord, digitAt and cellPlace, on Hash.drawn from string 5 on.
#[test]
fn agrees_with_lean() {
    assert_eq!(run(1, &[5, 3]).fs()[2].value(), 233048510673047889982033416385970977844);
    assert_eq!(run(2, &[5, 3, 3]).fs()[2].value(), 9888568723633046429177373517213414272);
    assert_eq!(run(3, &[5, 3]).es()[2].bits(), 321159023695673691601195529171077550706);
    assert_eq!([0, 33, 95].map(|i| run(4, &[5, 3]).bytes()[i]), [9, 132, 251]);
    assert_eq!([0, 33, 95, 96, 127, 128, 230].map(|i| run(5, &[5, 6]).bytes()[i]), [9, 4, 59, 24, 50, 55, 24]);
    assert_eq!(run(6, &[5, 3, 50331648]).nats(), [29067529, 39814312, 49402482]);
    assert_eq!(run(7, &[5, 8, 80, 10]).nats(), [9, 76, 38, 43, 20, 16, 68, 54]);
}

/// Likewise for lateCoin and primeOf.
#[test]
fn primes_agree_with_lean() {
    assert_eq!(run(8, &[5, 3]).fs()[2].value(), 23411952639852536070742747668280365684);
    let prime = |first| run(9, &[first, 209 * 16384]).fs()[0].value();
    assert_eq!(prime(5), 51659328771650531885774499246098693003);
    assert_eq!((5..45).fold(0, |x, first| x ^ prime(first)), 31159759629291052726975964232827648300);
}
