//! What the tool beside the program does. main.rs has its command line.
pub mod batch;

use batch::Input;
use sha2::{Digest as _, Sha256};
use sp1_sdk::blocking::{ProveRequest, Prover, ProverClient, SP1Stdin};
use sp1_sdk::{Elf, ExecutionReport, HashableKey, ProvingKey};
use std::mem::ManuallyDrop;
use std::panic::catch_unwind;
use std::path::Path;

pub type Fail = Box<dyn std::error::Error + Send + Sync>;

pub fn read(path: &Path) -> Result<Vec<u8>, Fail> {
    std::fs::read(path).map_err(|e| format!("{}: {e}", path.display()).into())
}

/// Writes a file that only this account can read.
pub fn write(path: &Path, bytes: &[u8]) -> Result<(), Fail> {
    let mut options = std::fs::OpenOptions::new();
    options.write(true).create(true).truncate(true);
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
    let mut file = options.open(path).map_err(|e| format!("{}: {e}", path.display()))?;
    Ok(std::io::Write::write_all(&mut file, bytes)?)
}

pub fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|x| format!("{x:02x}")).collect()
}

pub fn unhex(text: &str) -> Result<Vec<u8>, Fail> {
    let digit = |c: &u8| b"0123456789abcdef".iter().position(|x| x == c).map(|x| x as u8);
    let byte = |x: &[u8]| Some(16 * digit(&x[0])? + digit(x.get(1)?)?);
    text.as_bytes().chunks(2).map(byte).collect::<Option<_>>().ok_or("this isn't in small hex digits".into())
}

/// The program's input as one file, each byte string behind its length. `prove` takes it, perhaps on another machine.
pub fn pack(input: &Input) -> Vec<u8> {
    input.iter().flat_map(|x| [&(x.len() as u64).to_le_bytes()[..], x].concat()).collect()
}

pub fn unpack(mut file: &[u8]) -> Result<Input, Fail> {
    let mut input = Vec::new();
    while !file.is_empty() {
        let (n, rest) = file.split_first_chunk().ok_or("the input is cut short")?;
        let (part, rest) = rest.split_at_checked(u64::from_le_bytes(*n) as usize).ok_or("the input is cut short")?;
        input.push(part.to_vec());
        file = rest;
    }
    Ok(input)
}

/// Runs the program's code on this processor, which takes a second. Gives the public values, or why it refuses.
pub fn rehearse(input: &Input) -> Result<[u8; 128], Fail> {
    let mut parts = input.clone().into_iter();
    catch_unwind(move || fp2_program::run(|| parts.next().expect("the input is cut short"))).map_err(|why| {
        let why = why.downcast_ref::<String>().cloned().or(why.downcast_ref::<&str>().map(|x| x.to_string()));
        format!("refused: {}", why.unwrap_or_default()).into()
    })
}

fn stdin(input: &Input) -> SP1Stdin {
    let mut stdin = SP1Stdin::new();
    input.iter().for_each(|x| stdin.write_slice(x));
    stdin
}

/// Runs the program in SP1's executor, without a proof. After a refusal there are no public values, and the exit code is 1.
pub fn execute(elf: &[u8], input: &Input) -> Result<(Vec<u8>, ExecutionReport), Fail> {
    let client = ProverClient::builder().light().build();
    let (public, report) = client.execute(Elf::from(elf.to_vec()), stdin(input)).calculate_gas(true).run()?;
    Ok((public.to_vec(), report))
}

/// The SHA-256 of the ELF, and the program's key, which a contract holds.
pub fn key(elf: &[u8]) -> Result<[String; 2], Fail> {
    let key = ProverClient::builder().light().build().setup(Elf::from(elf.to_vec()))?;
    Ok([hex(&Sha256::digest(elf)), key.verifying_key().bytes32()])
}

/// Makes the Groth16 proof and checks it. Gives the program's key and the bundle.
pub fn prove(elf: &[u8], input: &Input) -> Result<(String, Vec<u8>), Fail> {
    let expected = rehearse(input)?;
    #[cfg(feature = "cuda")]
    let client = ProverClient::builder().cuda().build();
    #[cfg(not(feature = "cuda"))]
    let client = ProverClient::builder().cpu().build();
    // sp1-cuda 6.10.0 cleans up in a task of Tokio, and panics where there is no runtime, as here: after the proof is made, and
    // before anybody has it. So these two are never dropped. The process ends soon, and SP1's server on the GPU ends with it.
    let client = ManuallyDrop::new(client);
    let key = ManuallyDrop::new(client.setup(Elf::from(elf.to_vec())).map_err(|e| e.to_string())?);
    let proof = client.prove(&key, stdin(input)).groth16().run().map_err(|e| e.to_string())?;
    client.verify(&proof, key.verifying_key(), None)?;
    if proof.public_values.as_slice() != expected {
        return Err("the proof has other public values than the rehearsal".into());
    }
    Ok((key.verifying_key().bytes32(), bundle(&expected, &proof.bytes())?))
}

/// abi.encode(bytes publicValues, bytes proof): 640 bytes.
pub fn bundle(public: &[u8; 128], proof: &[u8]) -> Result<Vec<u8>, Fail> {
    if proof.len() != 356 {
        return Err(format!("a Groth16 proof has 356 bytes, and this has {}", proof.len()).into());
    }
    let word = |x: u16| [&[0; 30][..], &x.to_be_bytes()].concat();
    Ok([&word(0x40)[..], &word(0xe0), &word(128), public, &word(356), proof, &[0; 28]].concat())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// On a bundle of trustless-ai's that contracts on the ledger have taken.
    #[test]
    fn bundles_have_the_contracts_form() {
        let given = read(&Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../fixtures/small/bundle.bin")).unwrap();
        let public = given[96..224].try_into().unwrap();
        assert_eq!(bundle(&public, &given[256..612]).unwrap(), given);
        assert!(bundle(&public, &given[256..611]).is_err());
    }

    #[test]
    fn inputs_are_read_as_packed() {
        let input = vec![vec![1, 2, 3], vec![], vec![4; 300]];
        let packed = pack(&input);
        assert_eq!(unpack(&packed).unwrap(), input);
        assert!(unpack(&packed[..packed.len() - 1]).is_err());
    }

    #[test]
    fn hex_digits() {
        assert_eq!(unhex("00ff1a").unwrap(), [0, 255, 26]);
        assert!(unhex("0").is_err() && unhex("0G").is_err() && unhex("0A").is_err());
    }
}
