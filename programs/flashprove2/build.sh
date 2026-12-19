#!/bin/sh
# Builds the program, and prints its SHA-256 and its key.
#   sh build.sh          writes out/hashprove-flashprove2
#   sh build.sh twice    builds a copy in another folder as well, and compares
# It needs rustup's cargo and SP1 6.10.0 (sp1up --version 6.10.0), which brings the compiler `succinct`.
set -eu
cd "$(dirname "$0")"
here=$(pwd -P)
compiler="rustc 1.96.0-dev"
[ "$(rustc +succinct --version)" = "$compiler" ] || { echo "the toolchain succinct should be $compiler" >&2; exit 1; }

# These would change the program: SP1 reads its memory's limits from the first two, cargo its flags from the others.
unset SP1_ZKVM_MAX_MEMORY SP1_ZKVM_INPUT_REGION_SIZE RUSTFLAGS CARGO_ENCODED_RUSTFLAGS
for name in $(env | sed -n 's/^\(CARGO_PROFILE_RELEASE_[A-Z_]*\)=.*/\1/p'); do unset "$name"; done

sh verifier/check.sh

# Panics name source files, those of other crates with the folder of cargo's on this machine. So it is cut.
crates=$(cargo metadata --locked --format-version 1 | sed -n 's|.*"manifest_path":"\([^"]*\)/sp1-zkvm-6\.10\.0/Cargo\.toml".*|\1|p')
[ -n "$crates" ] || { echo "cargo doesn't say where its crates are" >&2; exit 1; }

# The program of the sources in $1, as $2/hashprove-flashprove2.
build() {
    (cd "$1/guest" && cargo prove build --locked --output-directory "$2" --elf-name hashprove-flashprove2 \
        --rustflags="--remap-path-prefix=$crates=/crates")
}

build "$here" "$here/out"
if [ "${1:-}" = twice ]; then
    other=$(cd "$(mktemp -d)" && pwd -P)
    trap 'rm -rf "$other"' EXIT
    cp -R Cargo.toml Cargo.lock verifier format guest "$other"
    (unset CARGO_TARGET_DIR; build "$other" "$other/out")
    cmp out/hashprove-flashprove2 "$other/out/hashprove-flashprove2" && echo "both folders give the same program"
fi
cargo run --release --manifest-path host/Cargo.toml -- key elf=out/hashprove-flashprove2
