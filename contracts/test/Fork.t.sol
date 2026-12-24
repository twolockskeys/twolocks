// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Base, KeySet} from "./Helpers.sol";
import {TwoLocks, TwoLocksFactory} from "../src/TwoLocks.sol";

interface IERC20 {
    function balanceOf(address) external view returns (uint256);
    function symbol() external view returns (string memory);
}

/// LOCAL FORK of Robinhood Chain (chain id 4663) with real stock-token contracts. Balances are given with forge
/// `deal` on the fork only; nothing is sent to the live chain. Skipped when FORK_RPC is not set.
contract ForkTest is Base {
    address constant NVDA = 0xd0601CE157Db5bdC3162BbaC2a2C8aF5320D9EEC;
    address constant TSLA = 0x322F0929c4625eD5bAd873c95208D54E1c003b2d;
    address constant SPY = 0x117cc2133c37B721F49dE2A7a74833232B3B4C0C;
    bool forked;

    function setUp() public {
        string memory rpc = vm.envOr("FORK_RPC", string(""));
        if (bytes(rpc).length == 0) return;
        vm.createSelectFork(rpc);
        forked = true;
        assertEq(block.chainid, 4663);
        (everyday,) = makeAddrAndKey("everyday");
        keys = new KeySet(keccak256("fork seed"), block.chainid, 0, 4);
        factory = new TwoLocksFactory();
        address[] memory t = new address[](3);
        uint256[] memory l = new uint256[](3);
        (t[0], l[0]) = (NVDA, 1e18);
        (t[1], l[1]) = (TSLA, 2e18);
        (t[2], l[2]) = (SPY, 1e18);
        wallet = factory.create(everyday, keys.pubSeed(), keys.root(), t, l, bytes32(0));
        deal(NVDA, address(wallet), 10e18);
        deal(TSLA, address(wallet), 20e18);
        deal(SPY, address(wallet), 5e18);
    }

    function test_fork_realStockTokens() public {
        if (!forked) return vm.skip(true);
        emit log_named_string("token 1", IERC20(NVDA).symbol());
        emit log_named_string("token 2", IERC20(TSLA).symbol());
        emit log_named_string("token 3", IERC20(SPY).symbol());
        emit log_named_uint("block.number (Arbitrum-style: an L1 block number)", block.number);

        // everyday key within limit works, over limit is refused
        vm.prank(everyday);
        wallet.spend(NVDA, shop, 1e18);
        assertEq(IERC20(NVDA).balanceOf(shop), 1e18);
        vm.prank(everyday);
        vm.expectRevert();
        wallet.spend(NVDA, shop, 1);

        // backup sends above the limit
        doBackup(TwoLocks.Action.Send, abi.encode(TSLA, shop, 15e18), 0);
        assertEq(IERC20(TSLA).balanceOf(shop), 15e18);

        // thief front-runs break glass with the everyday key: takes at most the rest of today's limits
        address thief = makeAddr("thief");
        vm.startPrank(everyday);
        wallet.spend(TSLA, thief, wallet.remainingToday(TSLA));
        wallet.spend(SPY, thief, wallet.remainingToday(SPY));
        vm.stopPrank();
        address[] memory toks = new address[](3);
        (toks[0], toks[1], toks[2]) = (NVDA, TSLA, SPY);
        doBackup(TwoLocks.Action.BreakGlass, abi.encode(rescue, toks), 1);
        assertEq(IERC20(TSLA).balanceOf(thief), 2e18);
        assertEq(IERC20(SPY).balanceOf(thief), 1e18);
        assertEq(IERC20(NVDA).balanceOf(rescue), 9e18);
        assertEq(IERC20(TSLA).balanceOf(rescue), 3e18);
        assertEq(IERC20(SPY).balanceOf(rescue), 4e18);
        assertEq(wallet.everyday(), address(0));
    }
}
