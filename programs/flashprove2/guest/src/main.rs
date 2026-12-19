//! The program for SP1's zkVM: it reads its private input and commits 128 bytes. All else is in lib.rs.
#![cfg_attr(target_os = "zkvm", no_main, feature(cfg_overflow_checks))]

#[cfg(target_os = "zkvm")]
mod zkvm {
    // Anthropic's verifier is only right if it is compiled like this.
    const _: () = assert!(usize::BITS == 64 && cfg!(overflow_checks) && cfg!(panic = "abort"));

    sp1_zkvm::entrypoint!(main);

    fn main() {
        sp1_zkvm::io::commit_slice(&fp2_program::run(sp1_zkvm::io::read_vec));
    }
}

#[cfg(not(target_os = "zkvm"))]
fn main() {
    panic!("this is a program for SP1's zkVM: sh build.sh builds it, and host/ runs it");
}
