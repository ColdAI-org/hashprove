use super::*;
use fp2_format::NO_LIMIT;

/// The lines of Anthropic's list that stand for plans for batches.
#[test]
fn the_plans_are_those_of_anthropics_list() {
    let list = include_str!("../../verifier/programs.sums");
    let lines = list.lines().filter(|x| !x.starts_with('#')).map(|x| x.split(' ').collect::<Vec<_>>());
    let (twins, batches): (Vec<_>, Vec<_>) = lines.partition(|x| x[4].contains('.'));
    assert_eq!((twins.len(), batches.len()), (61, 62));
    assert_eq!((batches[0][2], batches[0][0]), ("stored", plans::TOY));
    assert_eq!(batches[1..].iter().map(|x| x[0]).collect::<Vec<_>>(), plans::PLANS);
    assert!(twins.iter().all(|x| x[0] != plans::TOY && !plans::PLANS.contains(&x[0])));
    assert!(list.contains(&format!("# sources {}\n", &SOURCES[..64])));
}

/// A reply of these tokens, where 1 stops a reply and 3 closes a channel.
fn reply(tokens: &[u32], class: u32, limit: u64) -> Reply {
    Reply {
        slot: 0,
        class,
        passed: false,
        bits: 0,
        seed: [7; 32],
        temperature: 256,
        prompt: vec![5, 7, 9],
        tokens: tokens.to_vec(),
        stops: vec![1],
        closed: vec![3],
        limit,
        receipt: vec![0; 249],
        opening: vec![],
    }
}

fn reads(reply: &Reply) -> bool {
    passed(reply, &client(reply), 1024)
}

#[test]
fn exact_replies_pass_if_they_are_whole() {
    let passing = |tokens: &[u32], limit| reads(&reply(tokens, 0, limit));
    assert!(passing(&[5, 6, 1], NO_LIMIT)); // it ends by itself
    assert!(!passing(&[5, 6, 2], NO_LIMIT)); // it is cut short
    assert!(passing(&[5, 6, 2], 3)); // it has the length that was asked for
    assert!(!passing(&[5, 6, 2], 4));
    assert!(!passing(&[1, 6], 2)); // it goes on behind its end
    assert!(!passing(&[3, 6, 1], 3));
    assert!(!passing(&[3], 1)); // it closes a channel
    assert!(!passing(&[6, 3], 2));
    assert!(!passing(&[], 0));
    assert!(passing(&[1], NO_LIMIT));
    assert!(reads(&Reply { closed: vec![1, 3], ..reply(&[1], 0, NO_LIMIT) })); // it stops and closes, as its only token
    assert!(!reads(&Reply { closed: vec![1, 3], ..reply(&[5, 1], 0, NO_LIMIT) }));
    assert!(!reads(&Reply { seed: PIECE, ..reply(&[5, 6, 1], 0, NO_LIMIT) }));
}

#[test]
fn scored_replies_pass_within_flashproves_bars() {
    let long = [vec![5; 63], vec![1]].concat();
    let (low, confirmed) = (1, 22); // the lowest G above 0, without and with a confirmed last token
    assert!(!reads(&reply(&long, low, NO_LIMIT)));
    assert!(reads(&reply(&long, confirmed, NO_LIMIT)));
    assert!(reads(&reply(&[5; 64], low, 64))); // no last token to confirm
    assert!(!reads(&reply(&[5; 64], 6, 64))); // at this score every reply is valid
    assert!(!reads(&reply(&[5; 4], low, 4))); // too short to tell
    assert!(!reads(&Reply { temperature: 128, ..reply(&long, confirmed, NO_LIMIT) })); // no bars for it
    let mut prompt = vec![5; EDGE + 1 - 64];
    assert!(reads(&Reply { prompt: prompt.clone(), ..reply(&long, confirmed, NO_LIMIT) }));
    prompt.push(5);
    assert!(!reads(&Reply { prompt: prompt.clone(), ..reply(&long, confirmed, NO_LIMIT) }));
    assert!(reads(&Reply { prompt, ..reply(&long, 0, NO_LIMIT) })); // an exact one needs no bars
    let reply = reply(&long, confirmed, NO_LIMIT);
    assert!(passed(&reply, &client(&reply), EDGE));
    assert!(!passed(&reply, &client(&reply), EDGE + 1));
}
