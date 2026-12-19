use fp2_format as format;
use fp2_host::{Fail, batch, execute, hex, key, pack, prove, read, rehearse, unpack, write};
use std::collections::HashMap;
use std::io::Read;
use std::path::{Path, PathBuf};

const USAGE: &str = "HashProve's program for FlashProve 2: what it says about a batch, and the proof of it.

fp2 run programs=FOLDER ids=FILE batch=FOLDER requests=FILE out=FOLDER [leaves=N | fillers=FILE] [elf=FILE]
    Runs the program in SP1's executor, without a proof. This takes minutes to hours, and no GPU.
    programs  the plan's folder: plan, weights.program, safeguard.program and batch.program
    ids       FlashProve's file with the commitments to weights and safeguard
    batch     what the provider serves: proof, receipts, layout if there is one, and keep/
    requests  the requests to open, a line of JSON each, with prompt, reply, seed, temperature and stops, and where they were
              asked for limit, closed and number
    leaves    the size of the tree, a power of two. More leaves hide better how many replies are opened
    fillers   takes the file `fillers` of an earlier run, to get the same tree again
    It writes to out: public-values.hex, replies/SLOT.json for each customer, fillers, and input, which `prove` takes.
    All but the public values are as private as the replies.

fp2 prove out=FOLDER [elf=FILE]
    Makes the Groth16 proof for an earlier run, and writes bundle.bin, the 640 bytes that contracts take.
    It needs Linux, an NVIDIA GPU with 26 GB free, network for SP1's circuit files, 6 GB, and a build with
    --features cuda,sp1-sdk/native-gnark. Anthropic's toy, 0.9 billion cycles, took 7 minutes on an A40. trustless-ai's proof of
    27 billion cycles with the same SP1 took 66 minutes on an A100. README.md says how many cycles a full batch may take.
    A build without cuda proves on the processor, which is far slower. One without native-gnark needs Docker for the last step.

fp2 key [elf=FILE]
    Prints the SHA-256 of the program and its key.

elf is what build.sh writes, out/hashprove-flashprove2, if it isn't given.";

struct Words(HashMap<String, String>);

impl Words {
    fn parse(words: &[String], known: &[&str]) -> Result<Words, Fail> {
        let mut all = HashMap::new();
        for word in words {
            let pair = word.split_once('=').filter(|(key, _)| known.contains(key));
            let (key, value) = pair.ok_or(format!("{word} has no place here. fp2 without words prints how to use it"))?;
            if all.insert(key.to_string(), value.to_string()).is_some() {
                return Err(format!("{key} is given twice").into());
            }
        }
        Ok(Words(all))
    }

    fn path(&self, key: &str) -> Result<PathBuf, Fail> {
        Ok(self.0.get(key).ok_or(format!("{key}= is needed"))?.into())
    }

    fn elf(&self) -> Result<Vec<u8>, Fail> {
        let built = concat!(env!("CARGO_MANIFEST_DIR"), "/../out/hashprove-flashprove2");
        read(self.0.get("elf").map_or(Path::new(built), Path::new))
    }

    /// The fillers' random bytes, for a tree with so many replies.
    fn fillers(&self, replies: usize) -> Result<Vec<u8>, Fail> {
        match (self.0.get("leaves"), self.0.get("fillers")) {
            (Some(_), Some(_)) => Err("leaves and fillers exclude each other".into()),
            (_, Some(file)) => read(Path::new(file)),
            (leaves, _) => {
                let leaves = leaves.map_or(Ok(replies.next_power_of_two()), |x| x.parse::<usize>())?;
                if !leaves.is_power_of_two() || leaves > format::MOST_LEAVES || leaves < replies {
                    return Err(format!("leaves has to be a power of two, at least {replies} and at most 2^20").into());
                }
                let mut random = vec![0; 32 * (leaves - replies)];
                std::fs::File::open("/dev/urandom")?.read_exact(&mut random)?;
                Ok(random)
            }
        }
    }
}

fn show(public: &[u8]) {
    let verdict = ["YES", "WITHIN LIMITS", "NO", "NOT A VERIFICATION"][public[8] as usize - 1];
    println!("verdict {} {verdict}\nmodel   {}\nbatch   {}\nroot    {}", public[8], hex(&public[16..48]), hex(&public[48..80]), hex(&public[80..112]));
}

fn run(words: &Words) -> Result<(), Fail> {
    let (out, elf) = (words.path("out")?, words.elf()?);
    let [programs, ids, folder, requests] = ["programs", "ids", "batch", "requests"].map(|x| words.path(x));
    let opened = batch::open(&programs?, &ids?, &folder?, &read(&requests?)?, |n| words.fillers(n))?;
    let expected = rehearse(&opened.input)?;
    show(&expected);
    let passing = opened.replies.iter().filter(|x| x.passed).count();
    println!("opened  {}, of which {passing} pass", opened.replies.len());

    let (public, report) = execute(&elf, &opened.input)?;
    if public != expected || report.exit_code != 0 {
        return Err("SP1's executor gives other public values than the rehearsal. Is this the ELF of these sources?".into());
    }
    println!("cycles  {} in SP1's executor, prover gas {}", report.total_instruction_count(), report.gas().unwrap_or(0));
    let mut parts: Vec<_> = report.cycle_tracker.iter().collect();
    parts.sort_by_key(|x| std::cmp::Reverse(*x.1));
    parts.iter().for_each(|(name, cycles)| println!("        {cycles:>14} {name}"));
    if cfg!(feature = "profiling") {
        let mut kinds: Vec<_> = report.opcode_counts.iter().filter(|x| *x.1 > 0).collect();
        kinds.sort_by_key(|x| std::cmp::Reverse(*x.1));
        kinds.iter().for_each(|(kind, n)| println!("        {n:>14} {kind}"));
    }

    std::fs::create_dir_all(out.join("replies"))?;
    write(&out.join("public-values.hex"), format!("{}\n", hex(&public)).as_bytes())?;
    write(&out.join("fillers"), opened.input.last().unwrap())?;
    write(&out.join("input"), &pack(&opened.input))?;
    for (slot, file) in batch::files(&opened) {
        write(&out.join(format!("replies/{slot}.json")), format!("{file}\n").as_bytes())?;
    }
    Ok(())
}

fn main() {
    let words: Vec<String> = std::env::args().skip(1).collect();
    let done = match words.split_first().map(|(x, rest)| (x.as_str(), rest)) {
        Some(("run", rest)) => {
            Words::parse(rest, &["programs", "ids", "batch", "requests", "out", "leaves", "fillers", "elf"]).and_then(|x| run(&x))
        }
        Some(("prove", rest)) => Words::parse(rest, &["out", "elf"]).and_then(|words| {
            let out = words.path("out")?;
            let (key, bundle) = prove(&words.elf()?, &unpack(&read(&out.join("input"))?)?)?;
            write(&out.join("bundle.bin"), &bundle)?;
            println!("proved under the key {key}: {}", out.join("bundle.bin").display());
            Ok(())
        }),
        Some(("key", rest)) => Words::parse(rest, &["elf"]).and_then(|words| {
            let [sum, key] = key(&words.elf()?)?;
            println!("sha256 {sum}\nkey    {key}");
            Ok(())
        }),
        _ => Err(USAGE.into()),
    };
    if let Err(why) = done {
        eprintln!("{why}");
        std::process::exit(1);
    }
}
