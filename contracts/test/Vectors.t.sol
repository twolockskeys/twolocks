// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Test} from "forge-std/Test.sol";
import {Keys} from "./Helpers.sol";
import {WotsVerifier} from "../src/WotsVerifier.sol";

/// The published test vectors (vectors/test-vectors.json, made by the JS engine) agree with the Solidity reference
/// derivation and with the on-chain verifier.
contract VectorsTest is Test {
    function check(uint256 k) internal view {
        string memory j = vm.readFile("../vectors/test-vectors.json");
        string memory p = string.concat("$[", vm.toString(k), "]");
        bytes32 seed = vm.parseJsonBytes32(j, string.concat(p, ".seed"));
        uint256 chainId = vm.parseJsonUint(j, string.concat(p, ".chainId"));
        uint32 account = uint32(vm.parseJsonUint(j, string.concat(p, ".account")));
        bytes32 ps = Keys.pubSeed(seed, chainId, account);
        assertEq(ps, vm.parseJsonBytes32(j, string.concat(p, ".pubSeed")), "pubSeed");
        assertEq(Keys.leaf(seed, chainId, account, 0), vm.parseJsonBytes32(j, string.concat(p, ".leaves.0")), "leaf 0");
        assertEq(Keys.leaf(seed, chainId, account, 255), vm.parseJsonBytes32(j, string.concat(p, ".leaves.255")), "leaf 255");
        uint256 index = vm.parseJsonUint(j, string.concat(p, ".sign.index"));
        bytes32 digest = vm.parseJsonBytes32(j, string.concat(p, ".sign.digest"));
        bytes32[] memory s = vm.parseJsonBytes32Array(j, string.concat(p, ".sign.sig"));
        bytes32[67] memory sig;
        for (uint256 i; i < 67; ++i) sig[i] = s[i];
        bytes32[67] memory ref = Keys.sign(seed, chainId, account, index, digest);
        for (uint256 i; i < 67; ++i) assertEq(sig[i], ref[i], "signature part");
        assertEq(this.verify(digest, sig, ps, index), Keys.leaf(seed, chainId, account, index), "verifier");
    }

    function verify(bytes32 d, bytes32[67] calldata sig, bytes32 ps, uint256 leaf) external pure returns (bytes32) {
        return WotsVerifier.leafFromSig(d, sig, ps, leaf);
    }

    function test_vector1() public view {
        check(0);
    }

    function test_vector2() public view {
        check(1);
    }
}
