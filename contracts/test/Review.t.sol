// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Base, KeySet, Keys} from "./Helpers.sol";
import {TwoLocks} from "../src/TwoLocks.sol";

/// A token whose transfer costs far more gas than a plain ERC-20 (proxies, compliance checks, hooks).
contract HeavyToken {
    mapping(address => uint256) public balanceOf;

    function mint(address to, uint256 a) external {
        balanceOf[to] += a;
    }

    function transfer(address to, uint256 a) external returns (bool) {
        uint256 start = gasleft();
        while (start - gasleft() < 200_000) {}
        balanceOf[msg.sender] -= a;
        balanceOf[to] += a;
        return true;
    }
}

/// Cases added by the internal review of 24 Dec 2026. Findings: docs/REVIEW.md.
contract ReviewTest is Base {
    HeavyToken heavy;

    function setUp() public {
        setUpWallet(24);
        heavy = new HeavyToken();
        heavy.mint(address(wallet), 5 * E);
    }

    /// Walks the gas up. Whatever a relayer picks, a call either reverts and leaves the key unused, or moves the token.
    function starve(TwoLocks.Action action, bytes memory params) internal {
        (bytes32[67] memory sig, bytes32[8] memory path) = signed(action, params, 0);
        for (uint256 g = 200_000; g < 1_500_000; g += 5_000) {
            (bool ok,) = address(wallet).call{gas: g}(abi.encodeCall(TwoLocks.backup, (action, params, 0, sig, path)));
            if (!ok) {
                assertEq(wallet.nextIndex(), 0, "a starved call must not use the key");
                continue;
            }
            assertEq(heavy.balanceOf(rescue), 5 * E, "key used, but the token did not move");
            return;
        }
        revert("never landed");
    }

    function test_starvedSendOfHeavyTokenCannotBurnKey() public {
        starve(TwoLocks.Action.Send, abi.encode(address(heavy), rescue, 5 * E));
    }

    function test_starvedBreakGlassCannotLeaveTokenBehind() public {
        vm.deal(address(wallet), 0);
        address[] memory tokens = new address[](1);
        tokens[0] = address(heavy);
        starve(TwoLocks.Action.BreakGlass, abi.encode(rescue, tokens));
    }

    function test_oldKeySetCannotComeBack() public {
        bytes32 oldRoot = wallet.root();
        bytes32 oldSeed = wallet.pubSeed();
        // installing the set that is in use now would reset the floor and revive every spent signature
        doBackup(TwoLocks.Action.ReplaceBackup, abi.encode(oldSeed, oldRoot), 0);
        assertEq(wallet.nextIndex(), 1, "the floor must not go back for a set that was used before");
    }

    function test_nothingIsSentToTheZeroAddress() public {
        uint256 before = address(wallet).balance;
        doBackup(TwoLocks.Action.BreakGlass, abi.encode(address(0), new address[](0)), 0);
        assertEq(address(wallet).balance, before, "ETH must not go to address(0)");
        assertEq(wallet.everyday(), everyday, "a break glass to nowhere must change nothing");
    }
}
