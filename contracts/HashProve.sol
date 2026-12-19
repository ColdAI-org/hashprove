// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.28;

import {IAgentVerifier} from "./vendor/flashprove-onchain/interfaces/IAgentVerifier.sol";
import {IERC165} from "./vendor/flashprove-onchain/interfaces/IERC165.sol";
import {IProofVerifier} from "./vendor/flashprove-onchain/interfaces/IProofVerifier.sol";

/// @title HashProve: settle FlashProve inference proofs on Hedera
/// @notice A provider registers a model: a FlashProve commitment, the SP1 program that checks proofs against
///         it, and the verdicts that count. Anyone may then settle a proof for one of their own tasks.
///         ERC-8274's outer layer (IAgentVerifier), where `agentId` is the model ID.
///
///         REPEATS. For each caller, a task settles once and a proof settles one task. A task whose proof was
///         refused can be tried again.
///
///         PRIVACY. Everything passed to this contract is public for good. A bundle holds no prompt, reply or
///         weights, but its output hash covers a line that is easy to guess, so it gives away the LENGTH of
///         prompt and reply. Where that matters, seal the proof on the Consensus Service instead (PRIVACY.md).
///
///         TRUST. A proof shows that the program named by `programVKey` printed these public values. Any
///         program can print "YES", so a model ID is worth what its program is worth. Pin a model ID that you
///         have checked; never take one from whoever sends the proof.
///
///         SPACE. Hedera lets a contract keep 16,384,000 words. Each settled proof takes two here and each model
///         up to four, so one day `register` and `verify` can stop working, for everybody. `check` and `checkProof`
///         cannot: a contract that must never be blocked calls one of them and keeps its own list of used proofs.
///
/// @dev No owner, no upgrade, no fee, no custody of funds.
contract HashProve is IAgentVerifier, IERC165 {
    enum Status {
        Accepted,
        UnknownModel,
        RevokedModel,
        TaskAlreadySettled,
        ProofAlreadySettled,
        MalformedBundle,
        WrongCommitment,
        VerdictNotAccepted,
        CallFailed,
        DigestMismatch,
        ProofRejected
    }

    struct Model {
        address provider;
        uint40 registeredAt;
        uint40 revokedAt; // 0 while live
        uint16 acceptedVerdicts; // bit n set: FPV1 verdict n counts
        bytes32 commitmentId;
        bytes32 programVKey;
        bytes32 artifactsDigest; // digest of the public files behind the commitment, or 0
    }

    event ModelRegistered(
        bytes32 indexed modelId,
        address indexed provider,
        bytes32 indexed commitmentId,
        bytes32 programVKey,
        bytes32 artifactsDigest,
        uint16 acceptedVerdicts,
        string uri
    );
    event ModelRevoked(bytes32 indexed modelId, string reason);
    /// @notice Beside ERC-8274's VerificationCompleted, which names neither the caller nor a reason. Read this
    ///         one: anybody can settle a proof under your task ID, but only as themselves.
    event Outcome(bytes32 indexed modelId, address indexed caller, bytes32 indexed taskId, Status status);

    error InvalidModel();
    error AlreadyRegistered();
    error NotProvider();
    error AlreadyRevoked();
    error TextTooLong();
    error NotEnoughGas(uint256 needed);
    /// @dev The check used up its gas: a point of the proof is not on its curve, or the precompiles cost more than
    ///      today. That is no verdict on the proof, so it is not recorded as one.
    error CheckIncomplete();

    /// @notice Gas handed to the proof check. A finished one takes about 230,000. A point that is not on its curve
    ///         makes the precompiles burn all they are given: without this cap, that would be a whole 15M-gas call.
    uint256 public constant VERIFY_GAS = 600_000;
    /// @dev What must be left at the check, so that VERIFY_GAS really arrives (a call passes on at most 63/64)
    ///      and the outcome can be stored. Without it, a caller could starve a valid proof into a rejection.
    uint256 private constant GAS_AT_CHECK = VERIFY_GAS + VERIFY_GAS / 63 + 90_000;

    uint256 private constant MAX_TEXT = 256;

    /// @dev abi.encode(bytes publicValues, bytes sp1Proof) with 128 and 356 bytes has this one layout.
    uint256 private constant BUNDLE_LENGTH = 640;
    uint256 private constant PV = 0x60;
    /// @dev "FPV1", schema version 1, two reserved zero bytes.
    uint256 private constant FPV1_HEADER = 0x4650563100010000;

    uint16 private constant YES = 1 << 1;
    uint16 private constant WITHIN_LIMITS = 1 << 2;

    /// @notice The stateless ERC-8274 proof verifier that every model uses.
    IProofVerifier public immutable proofVerifier;

    mapping(bytes32 modelId => Model) private _models;
    /// @notice The verification digest of a settled task, else 0. Each caller has task IDs of its own, so nobody
    ///         can use up another's. Those who call through one shared contract share them.
    mapping(address caller => mapping(bytes32 taskId => bytes32)) public settledTask;
    /// @notice Whether a caller has settled the proof with this input hash.
    mapping(address caller => mapping(bytes32 inputHash => bool)) public settledProof;

    constructor(IProofVerifier proofVerifier_) {
        require(address(proofVerifier_).code.length != 0, "HashProve: no verifier");
        proofVerifier = proofVerifier_;
    }

    // ------------------------------------------------------------------------------------------- models

    /// @param acceptedVerdicts 2 for YES (exact match), 4 for WITHIN LIMITS (clipped gap), 6 for both.
    /// @param uri Where the public files are. Informational: never trust it.
    function register(
        bytes32 commitmentId,
        bytes32 programVKey,
        bytes32 artifactsDigest,
        uint16 acceptedVerdicts,
        string calldata uri
    ) external returns (bytes32 modelId) {
        _mustMakeSense(commitmentId, programVKey, acceptedVerdicts);
        if (bytes(uri).length > MAX_TEXT) revert TextTooLong();

        modelId = modelIdOf(msg.sender, commitmentId, programVKey, artifactsDigest, acceptedVerdicts);
        Model storage m = _models[modelId];
        if (m.registeredAt != 0) revert AlreadyRegistered();

        m.provider = msg.sender;
        m.registeredAt = uint40(block.timestamp);
        m.acceptedVerdicts = acceptedVerdicts;
        m.commitmentId = commitmentId;
        m.programVKey = programVKey;
        m.artifactsDigest = artifactsDigest;
        emit ModelRegistered(
            modelId, msg.sender, commitmentId, programVKey, artifactsDigest, acceptedVerdicts, uri
        );
    }

    /// @notice Stops a model for good. Settled tasks stay settled.
    function revoke(bytes32 modelId, string calldata reason) external {
        Model storage m = _models[modelId];
        if (m.provider != msg.sender) revert NotProvider();
        if (m.revokedAt != 0) revert AlreadyRevoked();
        if (bytes(reason).length > MAX_TEXT) revert TextTooLong();
        m.revokedAt = uint40(block.timestamp);
        emit ModelRevoked(modelId, reason);
    }

    function modelOf(bytes32 modelId) external view returns (Model memory) {
        return _models[modelId];
    }

    /// @notice The ID commits to all that decides what a pass is worth, and to this deployment. `check` works it
    ///         out again, so whatever a constructor may have written into storage, an ID means what its hash says.
    function modelIdOf(
        address provider,
        bytes32 commitmentId,
        bytes32 programVKey,
        bytes32 artifactsDigest,
        uint16 acceptedVerdicts
    ) public view returns (bytes32) {
        return keccak256(
            abi.encode(
                block.chainid,
                address(this),
                provider,
                commitmentId,
                programVKey,
                artifactsDigest,
                acceptedVerdicts
            )
        );
    }

    // ------------------------------------------------------------------------------------------- proofs

    /// @inheritdoc IAgentVerifier
    /// @dev Returns false on a bad proof, as ERC-8274 asks, so the attempt is on record: integrators must read
    ///      `valid`. A false is about the proof that was sent, which may come from a stranger, and not about the
    ///      model or its reply. A revert is no verdict at all: never take it for a false.
    function verify(
        bytes32 taskId,
        bytes32 agentId,
        bytes32 inputHash,
        bytes32 outputHash,
        bytes calldata proof
    ) external returns (bool valid, bytes32 verificationDigest) {
        Status status;
        if (settledTask[msg.sender][taskId] != 0) status = Status.TaskAlreadySettled;
        else if (settledProof[msg.sender][inputHash]) status = Status.ProofAlreadySettled;
        else status = check(agentId, inputHash, outputHash, proof);
        valid = status == Status.Accepted;

        bytes32 profile = profileOf(agentId);
        bytes memory instanceId = abi.encodePacked(address(this));
        bytes memory chainId = abi.encodePacked("eip155:", _decimal(block.chainid)); // CAIP-2
        verificationDigest = keccak256(
            abi.encode(
                taskId, agentId, inputHash, outputHash, valid, profile, block.timestamp, instanceId, chainId
            )
        );
        if (valid) {
            settledTask[msg.sender][taskId] = verificationDigest;
            settledProof[msg.sender][inputHash] = true;
        }
        emit VerificationCompleted(
            taskId,
            agentId,
            verificationDigest,
            valid,
            inputHash,
            outputHash,
            profile,
            block.timestamp,
            instanceId,
            chainId
        );
        emit Outcome(agentId, msg.sender, taskId, status);
    }

    /// @notice The same check without a record. Free through a mirror node.
    /// @dev Reverts like `verify` if it could not be completed.
    function check(bytes32 modelId, bytes32 inputHash, bytes32 outputHash, bytes calldata proof)
        public
        view
        returns (Status)
    {
        Model memory m = _models[modelId];
        if (
            m.registeredAt == 0
                || modelIdOf(m.provider, m.commitmentId, m.programVKey, m.artifactsDigest, m.acceptedVerdicts)
                    != modelId
        ) return Status.UnknownModel;
        if (m.revokedAt != 0) return Status.RevokedModel;
        return checkProof(m.commitmentId, m.programVKey, m.acceptedVerdicts, inputHash, outputHash, proof);
    }

    /// @notice The same for a commitment and a program that the caller names, without a registered model. Nobody
    ///         can withdraw those, and nothing has to be stored.
    function checkProof(
        bytes32 commitmentId,
        bytes32 programVKey,
        uint16 acceptedVerdicts,
        bytes32 inputHash,
        bytes32 outputHash,
        bytes calldata proof
    ) public view returns (Status) {
        _mustMakeSense(commitmentId, programVKey, acceptedVerdicts);
        if (
            proof.length != BUNDLE_LENGTH || _word(proof, 0) != 0x40 || _word(proof, 0x20) != 0xe0
                || _word(proof, 0x40) != 128 || _word(proof, 0xe0) != 356
        ) return Status.MalformedBundle;

        // FPV1: header 8, verdict 1, zero 1, call status 2, result status 4, commitment 32, input 32,
        // result 32, zero 16.
        uint256 head = _word(proof, PV) >> 128;
        if (head >> 64 != FPV1_HEADER || uint8(head >> 48) != 0 || _word(proof, PV + 112) >> 128 != 0) {
            return Status.MalformedBundle;
        }
        if (bytes32(_word(proof, PV + 16)) != commitmentId) return Status.WrongCommitment;
        // forge-lint: disable-next-line(incorrect-shift)
        if (uint256(acceptedVerdicts) & (1 << uint8(head >> 56)) == 0) return Status.VerdictNotAccepted;
        if (uint48(head) != 0) return Status.CallFailed;
        if (bytes32(_word(proof, PV + 48)) != inputHash || bytes32(_word(proof, PV + 80)) != outputHash) {
            return Status.DigestMismatch;
        }

        bytes memory call =
            abi.encodeCall(IProofVerifier.verify, (inputHash, outputHash, abi.encode(programVKey), proof));
        uint256 gasBefore = gasleft();
        if (gasBefore < GAS_AT_CHECK) revert NotEnoughGas(GAS_AT_CHECK);
        (bool ok, bytes memory ret) = address(proofVerifier).staticcall{gas: VERIFY_GAS}(call);
        if (ok && ret.length == 32 && uint256(bytes32(ret)) == 1) return Status.Accepted;
        if (gasBefore - gasleft() > VERIFY_GAS - VERIFY_GAS / 16) revert CheckIncomplete();
        return Status.ProofRejected;
    }

    /// @notice ERC-8274's agentProofProfile for a model: which verifier, in which version, for which program. An
    ///         unknown model has the profile of program key 0.
    function profileOf(bytes32 modelId) public view returns (bytes32) {
        return keccak256(
            abi.encode(
                address(proofVerifier),
                proofVerifier.proofProfile(),
                keccak256(abi.encode(_models[modelId].programVKey))
            )
        );
    }

    function supportsInterface(bytes4 interfaceId) external pure returns (bool) {
        return interfaceId == type(IAgentVerifier).interfaceId || interfaceId == type(IERC165).interfaceId;
    }

    /// @dev No other bit may be set: whoever took the verdict NO would turn refusals into passes.
    function _mustMakeSense(bytes32 commitmentId, bytes32 programVKey, uint16 acceptedVerdicts) private pure {
        if (
            commitmentId == 0 || programVKey == 0 || acceptedVerdicts == 0
                || acceptedVerdicts & ~(YES | WITHIN_LIMITS) != 0
        ) revert InvalidModel();
    }

    function _decimal(uint256 n) private pure returns (bytes memory digits) {
        uint256 length = 1;
        for (uint256 rest = n; rest > 9; rest /= 10) {
            ++length;
        }
        digits = new bytes(length);
        for (; length != 0; n /= 10) {
            digits[--length] = bytes1(uint8(48 + n % 10));
        }
    }

    function _word(bytes calldata data, uint256 offset) private pure returns (uint256) {
        return uint256(bytes32(data[offset:offset + 32]));
    }
}
