#!/usr/bin/env python3
"""Works out the numbers of docs/FLASHPROVE2.md a second time, from that page alone and without the Rust.

    python3 -I second.py FIXTURE [RELEASE]

FIXTURE is a folder like fixtures/flashprove2-program. With RELEASE, an unpacked FlashProve 0.20.0, the digests of the plan and of
the stored toy's proof are computed from the files too. Ends with exit code 1 if a number differs.
"""
import hashlib
import json
import struct
import sys
from pathlib import Path


def H(*parts):
    return hashlib.sha256(b"".join(parts)).digest()


def F(file):
    if len(file) % 128 % 2 == 1 and file[-1] == 0x40:
        file += bytes(41) + b"\x40"
    return hashlib.blake2b(file).digest()[:32]


def u32(x):
    return struct.pack("<I", x)


def u64(x):
    return struct.pack("<Q", x)


def tokens(x):
    return u32(len(x)) + b"".join(map(u32, x))


def score(c, m):
    G = min(2816 * m, (m + 128) * [0, 4, 8, 16, 32, 64, 2816][c % 7])
    K = min(m, [0, 1 + m // 1024, m][c // 7 % 3])
    return G, K, c // 21 % 2


def passes(request, c):
    """FlashProve's rule for one reply (proved/src/reading.rs), for plans of at most 2^18 rows."""
    prompt, reply, limit = request["prompt"], request["reply"], request.get("limit")
    stops, closed = set(request["stops"]), set(request.get("closed") or [])
    m, (G, _, E) = len(reply), score(c, len(reply))
    assert limit is None or m <= limit, "a reply longer than its limit can't be opened"
    if m == 0 or request["seed"] == "ff" * 32 or (stops | closed) & set(reply[:-1]):
        return False
    finished = reply[-1] in stops and not (reply[-1] in closed and m > 1)
    if not finished and (reply[-1] in closed or limit is None or m < limit):
        return False
    if G == 0:
        return True
    bar = next((x for x in (1, 2, 4, 8, 16) if G <= 4 * min(704 * m, (m + 128) * x)), 32)
    listed = len(prompt) + m <= 2**18 + 1 and request["temperature"] in (0, 256) and G != 2816 * m
    telling = m >= 64 or len(prompt) <= 1024 and (m + 128) * bar <= 24 * m
    return listed and (not finished or m > 1 and E == 1) and telling


def model(plan, weights, safeguard):
    return H(b"HashProve/flashprove2-model/v1\0", plan, weights, safeguard)


def batch(model, proof, places):
    return H(b"HashProve/flashprove2-batch/v1\0", model, proof, places)


def leaf(request, reply, passed):
    receipt, opening = bytes.fromhex(reply["receipt"]), bytes.fromhex(reply["opening"])
    limit = request.get("limit")
    return H(
        b"\0HashProve/flashprove2-reply/v1\0",
        receipt[1:5],
        u32(reply["class"]),
        bytes([passed]),
        u64(reply["bits"]),
        bytes.fromhex(request["seed"]),
        u32(request["temperature"]),
        tokens(request["prompt"]),
        tokens(request["reply"]),
        tokens(sorted(set(request["stops"]))),
        tokens(sorted(set(request.get("closed") or []))),
        u64(2**64 - 1 if limit is None else limit),
        u32(len(receipt)) + receipt,
        u32(len(opening)) + opening,
    )


def filler(random):
    return H(b"\0HashProve/flashprove2-filler/v1\0", random)


def root(leaves):
    while len(leaves) > 1:
        leaves = [H(b"\x01", leaves[i], leaves[i + 1]) for i in range(0, len(leaves), 2)]
    return leaves[0]


def climb(node, index, path):
    for beside in path:
        node = H(b"\x01", beside, node) if index & 1 else H(b"\x01", node, beside)
        index >>= 1
    return node


def public_values(verdict, model, batch, root):
    return b"FPV1" + bytes([0, 1, 0, 0, verdict]) + bytes(7) + model + batch + root + bytes(16)


def main(fixture, release=None):
    fixture = Path(fixture)
    request, reply, numbers = (json.loads((fixture / f"{x}.json").read_text()) for x in ("request", "reply", "numbers"))
    given = {k: bytes.fromhex(v) for k, v in numbers.items() if isinstance(v, str)}
    good = True

    def same(what, ours, theirs):
        nonlocal good
        good &= ours == theirs
        print(f"{'same' if ours == theirs else 'DIFFERS'}  {what} {ours.hex() if isinstance(ours, bytes) else ours}")

    if release:
        toy = Path(release) / "examples/stored"
        [plan] = [x for x in Path(release).glob("proved/stored/*/plan")]
        ids = json.loads((toy / "ids").read_text())
        same("plan", F(plan.read_bytes()), given["plan"])
        same("proof", F((toy / "given/proof").read_bytes()), given["proof"])
        same("weights", bytes.fromhex(ids["weights"]), given["weights"])
        same("safeguard", bytes.fromhex(ids["safeguard"]), given["safeguard"])
    for name in ("plan", "weights", "safeguard"):
        same(f"{name} in the reply's file", bytes.fromhex(reply[name]), given[name])
    passed = passes(request, reply["class"])
    same("passed", passed, reply["passed"])
    m = model(given["plan"], given["weights"], given["safeguard"])
    same("model", m, given["model"])
    b = batch(m, given["proof"], given["places"])
    same("batch", b, given["batch"])
    x = leaf(request, reply, passed)
    same("leaf", x, given["leaf"])
    r = root([x] + [filler(bytes.fromhex(f)) for f in numbers["fillers"]])
    same("root", r, given["root"])
    same("root by the reply's path", climb(x, reply["index"], map(bytes.fromhex, reply["path"])), r)
    verdict = 4 if numbers["toy"] else 3 if not passed else 2 if score(reply["class"], len(request["reply"]))[0] else 1
    same("verdict", verdict, numbers["verdict"])
    same("public values", public_values(verdict, m, b, r), bytes.fromhex((fixture / "public-values.hex").read_text()))
    return 0 if good else 1


if __name__ == "__main__":
    if len(sys.argv) not in (2, 3):
        sys.exit(__doc__)
    sys.exit(main(*sys.argv[1:]))
