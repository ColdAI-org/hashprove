// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.28;

import {ISP1Verifier} from "./vendor/flashprove-onchain/interfaces/ISP1Verifier.sol";

/// @title Probe: check a proof on any EVM without deploying anything
/// @notice Never deployed. A read-only call runs this constructor, which creates Succinct's verifier from the
///         bytecode it is given, checks one proof, and returns the outcome in place of contract code.
contract Probe {
    constructor(
        bytes memory verifierInitcode,
        bytes32 programVKey,
        bytes memory publicValues,
        bytes memory proof
    ) {
        address verifier;
        assembly {
            verifier := create(0, add(verifierInitcode, 0x20), mload(verifierInitcode))
        }
        require(verifier != address(0), "Probe: no verifier");
        bool ok;
        try ISP1Verifier(verifier).verifyProof{gas: 600_000}(programVKey, publicValues, proof) {
            ok = true;
        } catch {}
        bytes memory out = abi.encode(ok, block.chainid, verifier.codehash);
        assembly {
            return(add(out, 0x20), mload(out))
        }
    }
}
