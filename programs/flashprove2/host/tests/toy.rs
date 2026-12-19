//! The tool and the built program on FlashProve's stored toy. FLASHPROVE names a folder with that release, and `sh build.sh`
//! comes first. In SP1's executor all this takes a quarter of an hour or so: cargo test --release.
#[path = "../../guest/tests/toy/mod.rs"]
mod toy;

use fp2_host::{batch, execute, hex, rehearse};
use toy::{BATCH, Input, MODEL, ROOT, at, spoilt};

const REQUEST: &str = r#"{"prompt":[5,7,9],"reply":[0,0,0,0],"seed":"1111111111111111111111111111111111111111111111111111111111111111","temperature":0,"limit":4,"stops":[1]}"#;

fn open(request: &str) -> Result<batch::Opened, fp2_host::Fail> {
    let (release, fillers) = (toy::release(), toy::toy().pop().unwrap());
    let stored = release.join("examples/stored");
    let plan = std::fs::read_dir(release.join("proved/stored"))?.map(|x| x.unwrap().path()).find(|x| x.join("plan").exists());
    batch::open(&plan.unwrap(), &stored.join("ids"), &stored.join("given"), request.as_bytes(), |_| Ok(fillers))
}

fn changed(from: &str, to: &str) -> String {
    assert!(REQUEST.contains(from));
    REQUEST.replace(from, to)
}

#[test]
fn a_providers_files_become_the_programs_input() {
    let opened = open(REQUEST).unwrap();
    assert!(opened.input == toy::toy());
    for same in [r#""number":0,"stops":[1]"#, r#""stops":[1,1],"closed":[]"#, r#""stops":[1],"closed":null,"number":null"#] {
        assert!(open(&changed(r#""stops":[1]"#, same)).unwrap().input == toy::toy(), "{same}");
    }
    let [(0, file)] = &batch::files(&opened)[..] else { panic!("one reply is opened") };
    let root = fp2_format::root(batch::leaves(&opened));
    assert_eq!((hex(&root).as_str(), file["index"].as_u64(), file["path"].as_array().unwrap().len()), (ROOT, Some(0), 2));
}

/// fixtures/flashprove2-program has what the tool gives for the toy, for the tests of other implementations.
#[test]
fn the_fixture_is_what_the_tool_gives() {
    let fixture = |name: &str| {
        std::fs::read_to_string(format!("{}/../../../fixtures/flashprove2-program/{name}", env!("CARGO_MANIFEST_DIR"))).unwrap()
    };
    let opened = open(&fixture("request.json")).unwrap();
    assert_eq!(fixture("public-values.hex").trim(), hex(&rehearse(&opened.input).unwrap()));
    let json = |text: &str| serde_json::from_str::<serde_json::Value>(text).unwrap();
    assert_eq!(json(&fixture("reply.json")), batch::files(&opened)[0].1);
    let numbers = json(&fixture("numbers.json"));
    assert_eq!(numbers["leaf"], hex(&batch::leaves(&opened)[0]));
    assert_eq!([&numbers["model"], &numbers["batch"], &numbers["root"]], [MODEL, BATCH, ROOT]);
}

#[test]
fn requests_that_a_leaf_cannot_hold_are_refused() {
    let stops = r#""stops":[1]"#;
    let cases = [
        (stops, r#""stops":[1],"cut":false"#, "the key cut"),
        (stops, r#""stops":[1],"unlisted":true"#, "the key unlisted"),
        (stops, r#""stops":[1],"ending":"finished""#, "the key ending"),
        (stops, r#""stops":[1],"piece":0"#, "the key piece"),
        (stops, r#""closed":[1]"#, "no stops"),
        (stops, r#""stops":[1],"number":1"#, "no receipt"),
        (stops, r#""stops":[4294967296]"#, "something else than tokens"),
        (r#""limit":4"#, r#""limit":3"#, "longer than its limit"),
    ];
    for (from, to, why) in cases {
        let refusal = open(&changed(from, to)).err().expect(to).to_string();
        assert!(refusal.contains(why), "{to}: {refusal}");
    }
}

fn run(input: &Input) -> (String, u64) {
    let elf = std::fs::read(concat!(env!("CARGO_MANIFEST_DIR"), "/../out/hashprove-flashprove2")).expect("sh build.sh comes first");
    let (public, report) = execute(&elf, input).unwrap();
    (hex(&public), report.exit_code)
}

#[test]
fn the_built_program_accepts_the_toy() {
    let start = format!("465056310001000004{}{MODEL}{BATCH}", "0".repeat(14));
    assert_eq!(run(&toy::toy()), (format!("{start}{ROOT}{}", "0".repeat(32)), 0));
    let mut other = toy::toy();
    other[at("fillers")][0] ^= 1;
    let (public, code) = run(&other);
    assert_eq!((&public[..160], code), (&start[..], 0));
    assert_ne!(&public[160..224], ROOT);
}

#[test]
fn the_built_program_refuses_changed_inputs() {
    for (what, input, _) in spoilt() {
        assert_eq!(run(&input), (String::new(), 1), "{what}");
        println!("refused in SP1's executor: {what}");
    }
}
