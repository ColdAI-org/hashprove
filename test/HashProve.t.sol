// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.28;

import {HashProve} from "../contracts/HashProve.sol";
import {IAgentVerifier} from "../contracts/vendor/flashprove-onchain/interfaces/IAgentVerifier.sol";
import {IERC165} from "../contracts/vendor/flashprove-onchain/interfaces/IERC165.sol";
import {IProofVerifier} from "../contracts/vendor/flashprove-onchain/interfaces/IProofVerifier.sol";
import {
    FlashProvePublicValues
} from "../contracts/vendor/flashprove-onchain/libraries/FlashProvePublicValues.sol";
import {FlashProveZKVerifier} from "../contracts/vendor/flashprove-onchain/zk/FlashProveZKVerifier.sol";

interface Vm {
    struct Log {
        bytes32[] topics;
        bytes data;
        address emitter;
    }

    function recordLogs() external;
    function getRecordedLogs() external returns (Log[] memory);
    function readFileBinary(string calldata) external view returns (bytes memory);
    function readFile(string calldata) external view returns (string memory);
    function parseJsonBytes32(string calldata, string calldata) external pure returns (bytes32);
    function parseJsonBytes(string calldata, string calldata) external pure returns (bytes memory);
    function prank(address) external;
    function expectRevert(bytes4) external;
    function expectPartialRevert(bytes4) external;
    function assume(bool) external pure;
    function warp(uint256) external;
    function chainId(uint256) external;
    function store(address, bytes32, bytes32) external;
    function toString(uint256) external pure returns (string memory);
}

/// Says yes to everything: what is left is HashProve's own reading of the bundle.
contract YesVerifier is IProofVerifier {
    function verify(bytes32, bytes32, bytes calldata, bytes calldata) external pure returns (bool) {
        return true;
    }

    function proofSystem() external pure returns (string memory) {
        return "test/yes";
    }

    function proofProfile() external pure returns (bytes32) {
        return bytes32(uint256(1));
    }
}

/// Stands in for a check that never ends, and for one that ends with "no" after using a given amount of gas.
contract SlowVerifier is IProofVerifier {
    uint256 public gasToUse;

    function set(uint256 gas_) external {
        gasToUse = gas_;
    }

    function verify(bytes32, bytes32, bytes calldata, bytes calldata) external view returns (bool) {
        uint256 start = gasleft();
        uint256 use = gasToUse;
        while (use == 0 || start - gasleft() < use) {}
        return false;
    }

    function proofSystem() external pure returns (string memory) {
        return "test/slow";
    }

    function proofProfile() external pure returns (bytes32) {
        return bytes32(uint256(2));
    }
}

interface ISP1 {
    function verifyProof(bytes32 programVKey, bytes calldata publicValues, bytes calldata proof) external view;
}

contract Decoder {
    function decode(bytes memory pv) external pure returns (FlashProvePublicValues.Values memory) {
        return FlashProvePublicValues.decode(pv);
    }
}

contract HashProveTest {
    Vm private constant vm = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));
    uint16 private constant YES = 2;

    struct Fixture {
        bytes bundle;
        bytes32 vkey;
        bytes32 commitment;
        bytes32 input;
        bytes32 output;
    }

    HashProve private hp;
    ISP1 private succinct;
    Fixture private full;
    Fixture private small;
    bytes32 private fullModel;
    address private constant PROVIDER = address(0xA11CE);
    address private constant CLIENT = address(0xC11E);

    function setUp() public {
        // Succinct's own bytecode, as it runs on Ethereum and Base.
        bytes memory code = vm.parseJsonBytes(vm.readFile("artifacts/SP1Verifier.json"), ".bytecode");
        address sp1;
        assembly {
            sp1 := create(0, add(code, 0x20), mload(code))
        }
        require(
            sha256(sp1.code) == 0x7cde81642f1be1b21970c2cbfe19635d038cb0a33a124db71e3cee3acc96a781,
            "not Succinct's verifier"
        );
        succinct = ISP1(sp1);
        hp = new HashProve(new FlashProveZKVerifier(sp1));
        full = load("fixtures/full-size");
        small = load("fixtures/small");
        vm.warp(1_800_000_000);
        fullModel = register(full, YES);
    }

    function load(string memory dir) private view returns (Fixture memory f) {
        string memory j = vm.readFile(string.concat(dir, "/summary.json"));
        f.bundle = vm.readFileBinary(string.concat(dir, "/bundle.bin"));
        f.vkey = vm.parseJsonBytes32(j, ".vkey");
        f.commitment = vm.parseJsonBytes32(j, ".commitment_id");
        f.input = vm.parseJsonBytes32(j, ".input_digest");
        f.output = vm.parseJsonBytes32(j, ".output_hash");
    }

    function register(Fixture memory f, uint16 mask) private returns (bytes32) {
        vm.prank(PROVIDER);
        return hp.register(f.commitment, f.vkey, 0, mask, "");
    }

    function status(bytes32 model, Fixture memory f) private view returns (HashProve.Status) {
        return hp.check(model, f.input, f.output, f.bundle);
    }

    function eq(HashProve.Status a, HashProve.Status b) private pure {
        require(a == b, string.concat("status ", string(abi.encodePacked(uint8(48 + uint8(a))))));
    }

    // ------------------------------------------------------------------------------- real proofs

    /// Our program for FlashProve 2 made this one on 2026-12-19. Anthropic publishes only a toy, so its verdict is 4. The proof is
    /// good, and no model can accept it.
    function test_the_first_proof_for_FlashProve_2() public {
        bytes32 program = 0x00f8bc5b5f065e8e7ef5fcaa4ca9aaaa863aa31be6bc0c0e4a07243e86fe3cf3;
        bytes memory bundle = vm.readFileBinary("fixtures/flashprove2-program/bundle.bin");
        (bytes memory pv, bytes memory proof) = abi.decode(bundle, (bytes, bytes));
        succinct.verifyProof(program, pv, proof);
        FlashProvePublicValues.Values memory v = new Decoder().decode(pv);
        require(v.verdict == 4, "not the toy");
        bytes32 model = v.commitmentId;
        eq(hp.checkProof(model, program, 6, v.inputDigest, v.resultV1Digest, bundle), HashProve.Status.VerdictNotAccepted);
        pv[8] = bytes1(uint8(1)); // nobody can write a YES in its place
        bundle = abi.encode(pv, proof);
        eq(hp.checkProof(model, program, 6, v.inputDigest, v.resultV1Digest, bundle), HashProve.Status.ProofRejected);
    }

    function test_real_proofs_pass() public {
        eq(status(fullModel, full), HashProve.Status.Accepted);
        eq(status(register(small, YES), small), HashProve.Status.Accepted);
    }

    function test_settles_once_per_caller_and_records_it() public {
        bytes32 task = "task";
        vm.prank(CLIENT);
        (bool valid, bytes32 digest) = hp.verify(task, fullModel, full.input, full.output, full.bundle);
        require(valid && hp.settledTask(CLIENT, task) == digest && hp.settledProof(CLIENT, full.input));

        vm.prank(CLIENT);
        (valid,) = hp.verify(task, fullModel, full.input, full.output, full.bundle);
        require(!valid, "task twice");
        vm.prank(CLIENT);
        (valid,) = hp.verify("other task", fullModel, full.input, full.output, full.bundle);
        require(!valid, "proof twice");
        require(hp.settledTask(CLIENT, task) == digest, "record changed");
    }

    /// ERC-8274's digest, built a second time. Its chain ID is the text of CAIP-2.
    function test_the_digest_is_the_one_of_ERC_8274() public {
        uint256[6] memory chains = [uint256(295), 296, 1, 0, 10, type(uint64).max - 1];
        for (uint256 i; i < chains.length; i++) {
            vm.chainId(chains[i]);
            bytes32 model = register(full, YES);
            (, bytes32 digest) = hp.verify(bytes32(i + 1), model, full.input, full.output, full.bundle);
            bytes32 expected = keccak256(
                abi.encode(
                    bytes32(i + 1),
                    model,
                    full.input,
                    full.output,
                    i == 0, // afterwards the proof has been settled
                    hp.profileOf(model),
                    block.timestamp,
                    abi.encodePacked(address(hp)),
                    bytes(string.concat("eip155:", vm.toString(chains[i])))
                )
            );
            require(digest == expected, "ERC-8274 digest");
        }
    }

    /// Both events, for a proof that settles and for its repetition.
    function test_every_attempt_is_on_record_with_its_reason() public {
        for (uint256 i; i < 2; i++) {
            vm.recordLogs();
            vm.prank(CLIENT);
            (, bytes32 digest) = hp.verify("task", fullModel, full.input, full.output, full.bundle);
            Vm.Log[] memory logs = vm.getRecordedLogs();
            require(logs.length == 2 && logs[0].emitter == address(hp) && logs[1].emitter == address(hp));
            bytes32[] memory topics = logs[0].topics;
            require(
                topics.length == 4 && topics[0] == IAgentVerifier.VerificationCompleted.selector
                    && topics[1] == "task" && topics[2] == fullModel && topics[3] == digest,
                "VerificationCompleted"
            );
            require(
                keccak256(logs[0].data)
                    == keccak256(
                        abi.encode(
                            i == 0,
                            full.input,
                            full.output,
                            hp.profileOf(fullModel),
                            block.timestamp,
                            abi.encodePacked(address(hp)),
                            bytes("eip155:31337")
                        )
                    ),
                "its data"
            );
            topics = logs[1].topics;
            require(
                topics.length == 4 && topics[0] == HashProve.Outcome.selector && topics[1] == fullModel
                    && topics[2] == bytes32(uint256(uint160(CLIENT))) && topics[3] == "task",
                "Outcome"
            );
            eq(
                abi.decode(logs[1].data, (HashProve.Status)),
                i == 0 ? HashProve.Status.Accepted : HashProve.Status.TaskAlreadySettled
            );
        }
    }

    function test_a_settled_task_takes_no_other_proof() public {
        bytes32 smallModel = register(small, YES);
        vm.prank(CLIENT);
        (bool valid, bytes32 digest) = hp.verify("task", fullModel, full.input, full.output, full.bundle);
        require(valid);
        vm.prank(CLIENT);
        (valid,) = hp.verify("task", smallModel, small.input, small.output, small.bundle);
        require(!valid && hp.settledTask(CLIENT, "task") == digest, "task settled twice");
        require(!hp.settledProof(CLIENT, small.input), "a refused proof was used up");
        vm.prank(CLIENT);
        (valid,) = hp.verify("next task", smallModel, small.input, small.output, small.bundle);
        require(valid, "a refused proof must stay usable");
    }

    function test_nobody_can_use_up_anothers_task() public {
        vm.prank(address(0xBAD));
        (bool valid,) = hp.verify("task", fullModel, full.input, full.output, full.bundle);
        require(valid);
        vm.prank(CLIENT);
        (valid,) = hp.verify("task", fullModel, full.input, full.output, full.bundle);
        require(valid, "front-run");
    }

    // --------------------------------------------------------------------------------- tampering

    function testFuzz_any_flipped_bit_fails(uint256 at, uint8 bit) public view {
        // The last 28 bytes pad the proof and carry nothing.
        Fixture memory f = full;
        at %= 640 - 28;
        f.bundle[at] = bytes1(uint8(f.bundle[at]) ^ uint8(1 << (bit % 8)));
        try hp.check(fullModel, f.input, f.output, f.bundle) returns (HashProve.Status s) {
            require(s != HashProve.Status.Accepted, "accepted a changed bundle");
        } catch (bytes memory why) {
            require(at >= 0x100 && bytes4(why) == HashProve.CheckIncomplete.selector, "failed otherwise");
        }
    }

    function testFuzz_any_other_length_is_malformed(uint16 length) public view {
        vm.assume(length != 640);
        bytes memory b = new bytes(length);
        for (uint256 i; i < length && i < 640; i++) {
            b[i] = full.bundle[i];
        }
        eq(hp.check(fullModel, full.input, full.output, b), HashProve.Status.MalformedBundle);
    }

    /// One proof has one encoding: every bit around the three digests counts, whatever the proof verifier says.
    function test_a_bundle_has_one_encoding() public {
        HashProve yes = new HashProve(new YesVerifier());
        Fixture memory f = full;
        eq(yes.checkProof(f.commitment, f.vkey, 6, f.input, f.output, f.bundle), HashProve.Status.Accepted);
        for (uint256 at; at < 0x100; at++) {
            if (at >= 0x60 + 16 && at < 0x60 + 112) continue; // the digests, which have tests of their own
            for (uint256 bit; bit < 8; bit++) {
                f.bundle[at] ^= bytes1(uint8(1 << bit));
                HashProve.Status s = yes.checkProof(f.commitment, f.vkey, 6, f.input, f.output, f.bundle);
                require(s != HashProve.Status.Accepted, "a second encoding");
                if (at < 0x60 + 8 || at == 0x60 + 9 || at >= 0x60 + 112) {
                    eq(s, HashProve.Status.MalformedBundle);
                }
                f.bundle[at] ^= bytes1(uint8(1 << bit));
            }
        }
    }

    function test_proof_of_another_program_fails() public {
        Fixture memory f = full;
        f.vkey = small.vkey;
        eq(status(register(f, YES), f), HashProve.Status.ProofRejected);
    }

    function test_each_refusal_names_its_reason() public {
        eq(status("no such model", full), HashProve.Status.UnknownModel);
        eq(status(hp.modelIdOf(address(0), 0, 0, 0, 0), full), HashProve.Status.UnknownModel);
        Fixture memory f = full;
        f.commitment = small.commitment;
        eq(status(register(f, YES), f), HashProve.Status.WrongCommitment);
        eq(status(register(full, 4), full), HashProve.Status.VerdictNotAccepted);
        f = full;
        f.input = bytes32(uint256(f.input) ^ 1);
        eq(status(fullModel, f), HashProve.Status.DigestMismatch);
        f = full;
        f.output = 0;
        eq(status(fullModel, f), HashProve.Status.DigestMismatch);
        vm.prank(PROVIDER);
        hp.revoke(fullModel, "recalled");
        eq(status(fullModel, full), HashProve.Status.RevokedModel);
    }

    /// The same check for a commitment and a program that nobody registered.
    function test_a_proof_can_be_checked_without_a_model() public {
        Fixture memory f = small;
        HashProve.Status s = hp.checkProof(f.commitment, f.vkey, YES, f.input, f.output, f.bundle);
        eq(s, HashProve.Status.Accepted);
        s = hp.checkProof(f.commitment, full.vkey, YES, f.input, f.output, f.bundle);
        eq(s, HashProve.Status.ProofRejected);
        s = hp.checkProof(full.commitment, f.vkey, YES, f.input, f.output, f.bundle);
        eq(s, HashProve.Status.WrongCommitment);
        s = hp.checkProof(f.commitment, f.vkey, 4, f.input, f.output, f.bundle);
        eq(s, HashProve.Status.VerdictNotAccepted);
        uint16[6] memory bad = [uint16(0), 1, 8, 10, 32, 0xffff];
        for (uint256 i; i < bad.length; i++) {
            vm.expectRevert(HashProve.InvalidModel.selector);
            hp.checkProof(f.commitment, f.vkey, bad[i], f.input, f.output, f.bundle);
        }
        vm.expectRevert(HashProve.InvalidModel.selector);
        hp.checkProof(0, f.vkey, YES, f.input, f.output, f.bundle);
        vm.expectRevert(HashProve.InvalidModel.selector);
        hp.checkProof(f.commitment, 0, YES, f.input, f.output, f.bundle);
    }

    /// A constructor could write any model into storage. An ID still means only what its hash says.
    function test_a_planted_model_is_unknown() public {
        Fixture memory f = small;
        f.vkey = full.vkey; // "this program checks small proofs", under the ID of another model
        bytes32 planted = keccak256("an ID that looks harmless");
        bytes32 honest = register(f, YES);
        HashProve.Model memory m = hp.modelOf(honest);
        uint256 slot = uint256(keccak256(abi.encode(planted, uint256(0))));
        vm.store(
            address(hp),
            bytes32(slot),
            bytes32(uint256(uint160(m.provider)) | uint256(m.registeredAt) << 160 | uint256(YES) << 240)
        );
        vm.store(address(hp), bytes32(slot + 1), small.commitment);
        vm.store(address(hp), bytes32(slot + 2), small.vkey);
        m = hp.modelOf(planted);
        require(
            m.registeredAt != 0 && m.commitmentId == small.commitment && m.acceptedVerdicts == YES, "planted"
        );
        eq(status(planted, small), HashProve.Status.UnknownModel);
        (bool valid,) = hp.verify("task", planted, small.input, small.output, small.bundle);
        require(!valid, "a planted model settled a task");
    }

    // --------------------------------------------------------------------------------------- gas

    function test_a_broken_proof_cannot_burn_the_whole_gas_limit() public {
        Fixture memory f = full;
        f.bundle[0x100 + 355] ^= 0x01; // no longer a point of the curve: the precompile burns all it is given
        uint256 g = gasleft();
        vm.prank(CLIENT);
        vm.expectRevert(HashProve.CheckIncomplete.selector);
        hp.verify{gas: 14_000_000}("task", fullModel, f.input, f.output, f.bundle);
        g -= gasleft();
        require(g < 700_000, "burned too much");
    }

    /// ERC-8274: a check that runs out of gas is no verdict, so it must not come back as `false`.
    function test_a_check_that_runs_out_of_gas_is_no_verdict() public {
        SlowVerifier slow = new SlowVerifier();
        HashProve other = new HashProve(slow);
        bytes32 model = other.register(full.commitment, full.vkey, 0, YES, "");
        vm.expectRevert(HashProve.CheckIncomplete.selector);
        other.verify("task", model, full.input, full.output, full.bundle);
        slow.set(540_000); // it ends, just in time
        (bool valid,) = other.verify("task", model, full.input, full.output, full.bundle);
        require(!valid && other.settledTask(address(this), "task") == 0, "a finished check is a verdict");
        slow.set(575_000); // too close to the limit to tell
        vm.expectRevert(HashProve.CheckIncomplete.selector);
        other.verify("task", model, full.input, full.output, full.bundle);
    }

    function testFuzz_too_little_gas_never_records_a_rejection(uint256 gas_) public {
        gas_ = 30_000 + gas_ % 900_000;
        vm.prank(CLIENT);
        try hp.verify{gas: gas_}("task", fullModel, full.input, full.output, full.bundle) returns (
            bool valid, bytes32
        ) {
            require(valid, "a valid proof was starved into a rejection");
        } catch {}
        try hp.check{gas: gas_}(fullModel, full.input, full.output, full.bundle) returns (
            HashProve.Status s
        ) {
            require(s == HashProve.Status.Accepted, "a valid proof was starved into a wrong answer");
        } catch {}
    }

    // ------------------------------------------------------------------------------------ models

    function test_a_model_can_only_accept_passing_verdicts() public {
        uint16[6] memory bad = [uint16(0), 1, 8, 10, 32, 0xffff];
        for (uint256 i; i < bad.length; i++) {
            vm.expectRevert(HashProve.InvalidModel.selector);
            hp.register(full.commitment, full.vkey, 0, bad[i], "");
        }
        vm.expectRevert(HashProve.InvalidModel.selector);
        hp.register(0, full.vkey, 0, YES, "");
        vm.expectRevert(HashProve.InvalidModel.selector);
        hp.register(full.commitment, 0, 0, YES, "");
    }

    function test_registration_is_once_and_per_provider() public {
        vm.prank(PROVIDER);
        vm.expectRevert(HashProve.AlreadyRegistered.selector);
        hp.register(full.commitment, full.vkey, 0, YES, "");
        // Someone else's copy of the same commitment is another model, under their own name.
        vm.prank(CLIENT);
        bytes32 other = hp.register(full.commitment, full.vkey, 0, YES, "");
        require(other != fullModel && hp.modelOf(other).provider == CLIENT);
    }

    function test_only_the_provider_revokes_and_for_good() public {
        vm.prank(CLIENT);
        vm.expectRevert(HashProve.NotProvider.selector);
        hp.revoke(fullModel, "");
        vm.prank(PROVIDER);
        hp.revoke(fullModel, "");
        vm.prank(PROVIDER);
        vm.expectRevert(HashProve.AlreadyRevoked.selector);
        hp.revoke(fullModel, "");
        vm.prank(PROVIDER);
        vm.expectRevert(HashProve.AlreadyRegistered.selector);
        hp.register(full.commitment, full.vkey, 0, YES, "");
        vm.expectRevert(HashProve.NotProvider.selector);
        hp.revoke("no such model", "");
    }

    function test_the_ID_and_the_profile_commit_to_everything() public {
        HashProve other = new HashProve(hp.proofVerifier());
        bytes32 id = hp.modelIdOf(PROVIDER, full.commitment, full.vkey, 0, YES);
        require(id == fullModel, "the ID of the registered model");
        require(id != other.modelIdOf(PROVIDER, full.commitment, full.vkey, 0, YES), "deployment");
        require(id != hp.modelIdOf(CLIENT, full.commitment, full.vkey, 0, YES), "provider");
        require(id != hp.modelIdOf(PROVIDER, small.commitment, full.vkey, 0, YES), "commitment");
        require(id != hp.modelIdOf(PROVIDER, full.commitment, small.vkey, 0, YES), "program");
        require(id != hp.modelIdOf(PROVIDER, full.commitment, full.vkey, "files", YES), "files");
        require(id != hp.modelIdOf(PROVIDER, full.commitment, full.vkey, 0, 6), "verdicts");

        bytes32 smallModel = register(small, YES);
        IProofVerifier v = hp.proofVerifier();
        require(
            hp.profileOf(smallModel)
                == keccak256(abi.encode(address(v), v.proofProfile(), keccak256(abi.encode(small.vkey)))),
            "the profile"
        );
        require(hp.profileOf(smallModel) != hp.profileOf(fullModel), "names the program");
    }

    function test_long_text_is_refused() public {
        vm.expectRevert(HashProve.TextTooLong.selector);
        hp.register(full.commitment, full.vkey, 0, YES, string(new bytes(257)));
        vm.prank(PROVIDER);
        vm.expectRevert(HashProve.TextTooLong.selector);
        hp.revoke(fullModel, string(new bytes(257)));
    }

    // ------------------------------------------------------------------- the two readers of FPV1

    /// HashProve reads the block itself. It must agree with the community library on every header.
    function testFuzz_reads_FPV1_as_the_library_does(uint128 noise, uint8 keep, uint128 tail, bool clean)
        public
    {
        HashProve yes = new HashProve(new YesVerifier());
        bytes32 model = yes.register(full.commitment, full.vkey, 0, 6, "");
        bytes memory b = full.bundle;
        // Change a few header bytes at a time, so that many cases stay near a good header.
        for (uint256 i; i < 16; i++) {
            if (uint256(keccak256(abi.encode(keep, i))) % 8 == 0) {
                b[0x60 + i] = bytes1(uint8(noise >> (8 * i)));
            }
        }
        if (!clean) {
            for (uint256 i; i < 16; i++) {
                b[0x60 + 112 + i] = bytes1(uint8(tail >> (8 * i)));
            }
        }
        bytes memory pv = new bytes(128);
        for (uint256 i; i < 128; i++) {
            pv[i] = b[0x60 + i];
        }
        bool expected;
        try new Decoder().decode(pv) returns (FlashProvePublicValues.Values memory v) {
            expected = (v.verdict == 1 || v.verdict == 2) && v.callStatus == 0 && v.resultV1Status == 0;
        } catch {}
        bool got = yes.check(model, full.input, full.output, b) == HashProve.Status.Accepted;
        require(got == expected, "readers disagree");
    }

    function test_interfaces() public view {
        require(hp.supportsInterface(type(IAgentVerifier).interfaceId));
        require(hp.supportsInterface(type(IERC165).interfaceId));
        require(!hp.supportsInterface(0xffffffff));
    }
}
