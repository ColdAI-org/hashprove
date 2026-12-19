#!/bin/sh
# Checks that the verifier in this folder is Anthropic's, unchanged.
#   sh check.sh            compares the checksum `sources`, and each file with SUMS
#   sh check.sh RELEASE    also compares each file with the one in an unpacked FlashProve 0.20.0
# Only Cargo.toml, check.sh and SUMS are ours. SUMS has the lines of Anthropic's list FILES, under the names of this folder.
set -eu
unset CDPATH
export LC_ALL=C
[ $# = 0 ] || release=$(cd "$1" && pwd)
cd "$(dirname "$0")"

if command -v sha256sum > /dev/null; then sha() { sha256sum "$@"; } else sha() { shasum -a 256 "$@"; }; fi
sum() { sha | cut -c1-64; }

# What every plan begins with. As in Anthropic's proved/build.sh: each file without the lines that are comments.
want=e53536e0349fe977feb68fba141edd2a6151630332629f05fcb509689ed36efb
got=$({ echo flags; ls src/*.rs; printf 'FV/%s.lean\n' Lower/Note Lower/Twin Exe/Lower; } | while read -r name; do
    echo "$name" "$(sed -E '\%^ *(//|-- )%d; \%^/-.*-/$%d; \%^/-%,\%-/$%d' "$name" | sum)"
done | sum)
[ "$got" = $want ] || { echo "sources is $got, not $want" >&2; exit 1; }

theirs() { find . -type f ! -name Cargo.toml ! -name check.sh ! -name SUMS | sed 's%^\./%%' | sort; }
[ "$(theirs)" = "$(cut -c67- SUMS)" ] || { echo "SUMS names other files than this folder has" >&2; exit 1; }
sha -c SUMS > /dev/null

if [ $# = 1 ]; then
    theirs | while read -r name; do
        case $name in
        src/blake_ref.rs) from=third_party/blake2/proved_blake_ref.rs ;;
        src/clmul_soft.rs) from=third_party/boringssl/proved_clmul_soft.rs ;;
        LICENSE | NOTICE | third_party/*) from=$name ;;
        *) from=proved/$name ;;
        esac
        cmp "$name" "$release/$from"
    done
fi
echo "unchanged: $(theirs | wc -l | tr -d ' ') files, sources $want"
