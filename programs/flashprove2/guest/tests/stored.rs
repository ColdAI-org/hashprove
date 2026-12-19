//! The program on the toy, without SP1. host/tests runs the same in SP1's executor.
mod toy;

use fp2_format::Reply;
use toy::{BATCH, Input, MODEL, ROOT, at, reply, spoilt};

fn run(input: Input) -> String {
    let mut parts = input.into_iter();
    fp2_program::run(|| parts.next().unwrap()).iter().map(|x| format!("{x:02x}")).collect()
}

fn with(change: impl FnOnce(&mut Reply)) -> Input {
    let (mut input, mut reply) = (toy::toy(), reply());
    change(&mut reply);
    input[at("replies")] = reply.record();
    input
}

#[test]
fn the_toy_is_accepted_and_is_no_verification() {
    let expected = format!("465056310001000004{}{MODEL}{BATCH}{ROOT}{}", "0".repeat(14), "0".repeat(32));
    assert_eq!(run(toy::toy()), expected);
}

/// The batch counts once, whoever opens what, and the root tells the openings apart.
#[test]
fn fillers_and_the_customers_words_change_the_root_alone() {
    let mut roots = vec![ROOT.to_string()];
    let mut other = |input: Input| {
        let public = run(input);
        assert_eq!(public[..160], format!("465056310001000004{}{MODEL}{BATCH}", "0".repeat(14)));
        roots.push(public[160..224].into());
    };
    for fillers in [0, 1, 7] {
        let mut input = toy::toy();
        input[at("fillers")] = vec![9; 32 * fillers];
        other(input);
    }
    other(with(|r| r.stops = vec![1, 2]));
    other(with(|r| r.stops = vec![]));
    other(with(|r| r.closed = vec![2]));
    other(with(|r| (r.limit, r.passed) = (5, false)));
    roots.sort();
    roots.dedup();
    assert_eq!(roots.len(), 8);
}

#[test]
fn changed_inputs_are_refused() {
    for (what, input, why) in spoilt() {
        let refusal = std::panic::catch_unwind(|| run(input)).expect_err(&format!("accepted: {what}"));
        let said = refusal.downcast_ref::<String>().cloned().or(refusal.downcast_ref::<&str>().map(|x| x.to_string())).unwrap();
        assert!(said.contains(why), "{what}: {said}");
        println!("refused: {what}: {said}");
    }
}
