// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Base, Keys} from "./Helpers.sol";
import {TwoLocks} from "../src/TwoLocks.sol";

/// The JS engine (lib/keys.mjs) builds a full, real 256-key set; the contract accepts its signatures.
contract CrossSdkTest is Base {
    function ffi(string memory a, string memory b, string memory c, string memory d, string memory e) internal returns (bytes memory) {
        string[] memory cmd = new string[](7);
        (cmd[0], cmd[1], cmd[2], cmd[3], cmd[4], cmd[5], cmd[6]) = ("node", "../scripts/ffi.mjs", a, b, c, d, e);
        return vm.ffi(cmd);
    }

    function test_jsKeysAndSignaturesWorkOnChain() public {
        setUpWallet(1);
        bytes32 seed = keccak256("cross sdk seed");
        string memory cid = vm.toString(block.chainid);
        (bytes32 r, bytes32 ps) = abi.decode(ffi("keyset", vm.toString(seed), cid, "0", "0"), (bytes32, bytes32));
        assertEq(ps, Keys.pubSeed(seed, block.chainid, 0));
        address[] memory t = new address[](1);
        uint256[] memory l = new uint256[](1);
        t[0] = address(usd);
        l[0] = 1 ether;
        TwoLocks w = factory.create(everyday, ps, r, t, l, bytes32(uint256(77)));
        usd.mint(address(w), 500 ether);
        bytes memory params = abi.encode(address(usd), rescue, 400 ether);
        uint64 index = 201;
        bytes32 digest = w.digestOf(TwoLocks.Action.Send, params, index);
        (bytes32[67] memory sig, bytes32[8] memory path) =
            abi.decode(ffi("sign", vm.toString(seed), cid, vm.toString(uint256(index)), vm.toString(digest)), (bytes32[67], bytes32[8]));
        w.backup(TwoLocks.Action.Send, params, index, sig, path);
        assertEq(usd.balanceOf(rescue), 400 ether);
        assertEq(w.nextIndex(), 202);
    }
}
