#!/bin/sh
# Writes src/plans.rs from Anthropic's list verifier/programs.sums: every plan for batches. Lines with a dot in the last
# column are twins, which don't count, and `stored` is the toy.
set -eu
cd "$(dirname "$0")"
awk '
    BEGIN { print "// Made by plans.sh from verifier/programs.sums. Every digest is that of a file `plan`.\n" }
    /^#/ || $5 ~ /\./ { next }
    $3 == "stored" { toy = $1; next }
    { plan[n++] = "    \"" $1 "\", // " $3 ($4 == "-" ? "" : " " $4) }
    END {
        print "/// A toy of Anthropic'\''s. A proof under it proves nothing, so its verdict is always 4.\npub const TOY: &str = \"" toy "\";\n"
        print "pub const PLANS: [&str; " n "] = ["
        for (i = 0; i < n; i++) print plan[i]
        print "];"
    }' ../verifier/programs.sums > src/plans.rs
