// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Base, Keys, KeySet, MockToken} from "./Helpers.sol";
import {TwoLocks, TwoLocksFactory} from "../src/TwoLocks.sol";

contract GasEater {
    receive() external payable {
        while (true) {}
    }
}

contract TwoLocksTest is Base {
    function setUp() public {
        setUpWallet(24);
    }

    // ---------------------------------------------------------------- everyday key

    function test_everydaySpendsWithinLimit() public {
        vm.prank(everyday);
        wallet.spend(address(usd), shop, 60 * E);
        vm.prank(everyday);
        wallet.spend(address(usd), shop, 40 * E);
        assertEq(usd.balanceOf(shop), 100 * E);
        assertEq(wallet.remainingToday(address(usd)), 0);
        vm.prank(everyday);
        wallet.spend(address(0), shop, 1 * E);
        assertEq(shop.balance, 1 * E);
    }

    function test_refusal_everydayOverLimit() public {
        vm.prank(everyday);
        wallet.spend(address(usd), shop, 70 * E);
        uint256 d = wallet.today();
        vm.prank(everyday);
        vm.expectRevert(abi.encodeWithSelector(TwoLocks.OverDailyLimit.selector, address(usd), d, 70 * E, 100 * E));
        wallet.spend(address(usd), shop, 31 * E);
    }

    function test_limitResetsAtUtcMidnight() public {
        vm.prank(everyday);
        wallet.spend(address(usd), shop, 100 * E);
        vm.warp((block.timestamp / 1 days + 1) * 1 days); // 00:00 UTC next day
        vm.prank(everyday);
        wallet.spend(address(usd), shop, 100 * E);
        assertEq(usd.balanceOf(shop), 200 * E);
    }

    function test_tokenWithNoLimitIsLocked() public {
        MockToken other = new MockToken("OTHER", false);
        other.mint(address(wallet), 5 * E);
        vm.prank(everyday);
        vm.expectRevert();
        wallet.spend(address(other), shop, 1);
    }

    function test_onlyEverydayCanSpend() public {
        vm.expectRevert(TwoLocks.NotEveryday.selector);
        wallet.spend(address(usd), shop, 1);
    }

    function test_tokenThatReturnsNothing() public {
        vm.prank(everyday);
        wallet.spend(address(plain), shop, 50 * E);
        assertEq(plain.balanceOf(shop), 50 * E);
    }

    function test_lowerLimitIsInstant() public {
        vm.prank(everyday);
        wallet.lowerLimit(address(usd), 10 * E);
        assertEq(wallet.limit(address(usd)), 10 * E);
        vm.prank(everyday);
        vm.expectRevert();
        wallet.spend(address(usd), shop, 11 * E);
    }

    function test_refusal_everydayCannotRaiseLimit() public {
        vm.prank(everyday);
        vm.expectRevert(abi.encodeWithSelector(TwoLocks.NotLower.selector, 100 * E, 1000 * E));
        wallet.lowerLimit(address(usd), 1000 * E);
    }

    /// The everyday key has no way to replace the backup: there is no such function for it, and it cannot make a
    /// one-time signature. Trying with a made-up signature fails.
    function test_refusal_everydayCannotReplaceBackup() public {
        bytes memory params = abi.encode(bytes32(uint256(1)), bytes32(uint256(2)));
        bytes32[67] memory junk;
        bytes32[8] memory path = keys.path(0);
        vm.prank(everyday);
        vm.expectRevert(TwoLocks.BadSignature.selector);
        wallet.backup(TwoLocks.Action.ReplaceBackup, params, 0, junk, path);
        assertEq(wallet.root(), keys.root());
    }

    // ---------------------------------------------------------------- backup key

    function test_backupSendsAboveLimit() public {
        doBackup(TwoLocks.Action.Send, abi.encode(address(usd), shop, 900 * E), 0);
        assertEq(usd.balanceOf(shop), 900 * E);
        assertEq(wallet.nextIndex(), 1);
    }

    function test_backupRaisesLimit() public {
        doBackup(TwoLocks.Action.SetLimit, abi.encode(address(usd), 500 * E), 0);
        assertEq(wallet.limit(address(usd)), 500 * E);
        vm.prank(everyday);
        wallet.spend(address(usd), shop, 500 * E);
    }

    function test_backupReplacesEveryday() public {
        address fresh = makeAddr("fresh everyday");
        doBackup(TwoLocks.Action.ReplaceEveryday, abi.encode(fresh), 0);
        assertEq(wallet.everyday(), fresh);
        vm.prank(everyday);
        vm.expectRevert(TwoLocks.NotEveryday.selector);
        wallet.spend(address(usd), shop, 1);
        vm.prank(fresh);
        wallet.spend(address(usd), shop, 1);
    }

    function test_backupReplacesItself() public {
        KeySet next = new KeySet(keccak256("second seed"), block.chainid, 0, 2);
        doBackup(TwoLocks.Action.ReplaceBackup, abi.encode(next.pubSeed(), next.root()), 3);
        assertEq(wallet.root(), next.root());
        assertEq(wallet.nextIndex(), 0);
        keys = next;
        doBackup(TwoLocks.Action.Send, abi.encode(address(usd), shop, 1 * E), 0);
        assertEq(usd.balanceOf(shop), 1 * E);
    }

    function test_drillRecordsDateAndMovesNothing() public {
        uint256 ethBefore = address(wallet).balance;
        uint256 usdBefore = usd.balanceOf(address(wallet));
        doBackup(TwoLocks.Action.Drill, "", 0);
        assertEq(wallet.lastDrill(), block.timestamp);
        assertEq(address(wallet).balance, ethBefore);
        assertEq(usd.balanceOf(address(wallet)), usdBefore);
        assertEq(wallet.nextIndex(), 1, "an on-chain drill uses up exactly one key");
    }

    function test_refusal_replayedBackupSignature() public {
        bytes memory params = abi.encode(address(usd), shop, 200 * E);
        (bytes32[67] memory sig, bytes32[8] memory path) = signed(TwoLocks.Action.Send, params, 0);
        wallet.backup(TwoLocks.Action.Send, params, 0, sig, path);
        vm.expectRevert(abi.encodeWithSelector(TwoLocks.UsedKey.selector, uint64(1), uint64(0)));
        wallet.backup(TwoLocks.Action.Send, params, 0, sig, path);
        assertEq(usd.balanceOf(shop), 200 * E);
    }

    function test_refusal_reusedOneTimeKey() public {
        doBackup(TwoLocks.Action.Drill, "", 0);
        // a second, different message signed with key 0
        bytes memory params = abi.encode(address(usd), shop, 900 * E);
        (bytes32[67] memory sig, bytes32[8] memory path) = signed(TwoLocks.Action.Send, params, 0);
        vm.expectRevert(abi.encodeWithSelector(TwoLocks.UsedKey.selector, uint64(1), uint64(0)));
        wallet.backup(TwoLocks.Action.Send, params, 0, sig, path);
    }

    function test_skipAheadKillsLowerKeys() public {
        doBackup(TwoLocks.Action.Drill, "", 16); // restore skip
        assertEq(wallet.nextIndex(), 17);
        bytes memory params = abi.encode(address(usd), shop, 1);
        (bytes32[67] memory sig, bytes32[8] memory path) = signed(TwoLocks.Action.Send, params, 3);
        vm.expectRevert(abi.encodeWithSelector(TwoLocks.UsedKey.selector, uint64(17), uint64(3)));
        wallet.backup(TwoLocks.Action.Send, params, 3, sig, path);
    }

    function test_refusal_signatureForAnotherWallet() public {
        address[] memory t = new address[](1);
        uint256[] memory l = new uint256[](1);
        t[0] = address(usd);
        l[0] = 1;
        TwoLocks other = factory.create(everyday, keys.pubSeed(), keys.root(), t, l, bytes32(uint256(1)));
        usd.mint(address(other), 1000 * E);
        bytes memory params = abi.encode(address(usd), shop, 500 * E);
        (bytes32[67] memory sig, bytes32[8] memory path) = signed(TwoLocks.Action.Send, params, 0); // signed for `wallet`
        vm.expectRevert(TwoLocks.BadSignature.selector);
        other.backup(TwoLocks.Action.Send, params, 0, sig, path);
    }

    function test_refusal_signatureForAnotherChain() public {
        bytes memory params = abi.encode(address(usd), shop, 500 * E);
        (bytes32[67] memory sig, bytes32[8] memory path) = signed(TwoLocks.Action.Send, params, 0);
        vm.chainId(1);
        vm.expectRevert(TwoLocks.BadSignature.selector);
        wallet.backup(TwoLocks.Action.Send, params, 0, sig, path);
    }

    function test_refusal_changedParameters() public {
        (bytes32[67] memory sig, bytes32[8] memory path) = signed(TwoLocks.Action.Send, abi.encode(address(usd), shop, 1 * E), 0);
        vm.expectRevert(TwoLocks.BadSignature.selector);
        wallet.backup(TwoLocks.Action.Send, abi.encode(address(usd), relayer, 1 * E), 0, sig, path);
        vm.expectRevert(TwoLocks.BadSignature.selector);
        wallet.backup(TwoLocks.Action.BreakGlass, abi.encode(address(usd), shop, 1 * E), 0, sig, path);
    }

    function test_fillerLeafCannotSign() public {
        // leaf 200 is filler in this test set: no secret exists for it
        (bytes32[67] memory sig,) = signed(TwoLocks.Action.Drill, "", 200);
        bytes32[8] memory path = keys.path(200);
        vm.expectRevert(TwoLocks.BadSignature.selector);
        wallet.backup(TwoLocks.Action.Drill, "", 200, sig, path);
    }

    function test_indexOutOfRange() public {
        bytes32[67] memory sig;
        bytes32[8] memory path;
        vm.expectRevert(TwoLocks.KeysExhausted.selector);
        wallet.backup(TwoLocks.Action.Drill, "", 256, sig, path);
    }

    function test_failedActionStillUsesKey() public {
        doBackup(TwoLocks.Action.Send, abi.encode(address(usd), shop, 1_000_000 * E), 0); // more than the balance
        assertEq(wallet.nextIndex(), 1);
        assertEq(usd.balanceOf(shop), 0);
    }

    function test_relayerWithTooLittleGasCannotBurnKey() public {
        bytes memory params = abi.encode(rescue, new address[](0));
        (bytes32[67] memory sig, bytes32[8] memory path) = signed(TwoLocks.Action.BreakGlass, params, 0);
        // find a gas amount that passes verification but starves the action
        // walk the gas up: every starved call must revert and leave the key unused, and the first call that goes
        // through must have done the whole action (never "key used, action failed for lack of gas")
        bool sawOutOfGas;
        bool landed;
        for (uint256 g = 100_000; g < 2_000_000 && !landed; g += 1_000) {
            (bool ok, bytes memory ret) = address(wallet).call{gas: g}(
                abi.encodeCall(TwoLocks.backup, (TwoLocks.Action.BreakGlass, params, 0, sig, path))
            );
            if (!ok && ret.length == 4 && bytes4(ret) == TwoLocks.OutOfGas.selector) sawOutOfGas = true;
            if (ok) landed = true;
            else assertEq(wallet.nextIndex(), 0, "a starved call must not use the key");
        }
        assertTrue(sawOutOfGas, "expected an OutOfGas revert at some gas level");
        assertTrue(landed);
        assertEq(rescue.balance, 10 * E, "the first call that lands did the whole break glass");
        assertEq(wallet.everyday(), address(0));
    }

    function test_gasEatingRecipientDoesNotStrandKey() public {
        GasEater eater = new GasEater();
        doBackup(TwoLocks.Action.Send, abi.encode(address(0), address(eater), 1 * E), 0);
        assertEq(wallet.nextIndex(), 1, "send failed, key used, wallet can move on");
        doBackup(TwoLocks.Action.Send, abi.encode(address(0), shop, 1 * E), 1);
        assertEq(shop.balance, 1 * E);
    }

    function test_malformedParamsUseKeyAndMoveNothing() public {
        doBackup(TwoLocks.Action.Send, hex"1234", 0);
        assertEq(wallet.nextIndex(), 1);
    }

    function test_runIsSelfOnly() public {
        vm.expectRevert(TwoLocks.OnlySelf.selector);
        wallet.run(TwoLocks.Action.Drill, "");
    }

    // ---------------------------------------------------------------- break glass

    function test_breakGlassMovesEverythingAndRetiresEveryday() public {
        address[] memory toks = new address[](2);
        toks[0] = address(usd);
        toks[1] = address(plain);
        doBackup(TwoLocks.Action.BreakGlass, abi.encode(rescue, toks), 0);
        assertEq(wallet.everyday(), address(0));
        assertEq(usd.balanceOf(rescue), 1000 * E);
        assertEq(plain.balanceOf(rescue), 500 * E);
        assertEq(rescue.balance, 10 * E);
        vm.prank(everyday);
        vm.expectRevert(TwoLocks.NotEveryday.selector);
        wallet.spend(address(usd), shop, 1);
    }

    function test_breakGlassSkipsABrokenToken() public {
        MockToken bad = new MockToken("BAD", false);
        bad.mint(address(wallet), 5 * E);
        bad.breakIt();
        address[] memory toks = new address[](2);
        toks[0] = address(bad);
        toks[1] = address(usd);
        doBackup(TwoLocks.Action.BreakGlass, abi.encode(rescue, toks), 0);
        assertEq(usd.balanceOf(rescue), 1000 * E);
        assertEq(rescue.balance, 10 * E);
    }

    /// A thief holds the everyday key, sees the break-glass call waiting and gets in first. They can take at most what
    /// is left of today's limit per token; everything else reaches the rescue address in the same block.
    function test_thiefFrontRunsBreakGlass_takesAtMostTheDailyLimit() public {
        address thief = makeAddr("thief");
        vm.prank(everyday);
        wallet.spend(address(usd), shop, 30 * E); // owner already spent 30 today
        address[] memory toks = new address[](2);
        toks[0] = address(usd);
        toks[1] = address(plain);
        bytes memory params = abi.encode(rescue, toks);
        (bytes32[67] memory sig, bytes32[8] memory path) = signed(TwoLocks.Action.BreakGlass, params, 0);

        // the thief's transactions land first in the block
        vm.startPrank(everyday);
        wallet.spend(address(usd), thief, wallet.remainingToday(address(usd)));
        wallet.spend(address(plain), thief, wallet.remainingToday(address(plain)));
        wallet.spend(address(0), thief, wallet.remainingToday(address(0)));
        vm.expectRevert();
        wallet.spend(address(usd), thief, 1);
        vm.expectRevert(abi.encodeWithSelector(TwoLocks.NotLower.selector, 100 * E, type(uint256).max));
        wallet.lowerLimit(address(usd), type(uint256).max);
        vm.stopPrank();

        // then the rescue
        vm.prank(relayer);
        wallet.backup(TwoLocks.Action.BreakGlass, params, 0, sig, path);

        assertEq(usd.balanceOf(thief), 70 * E, "thief: rest of today's USDX limit");
        assertEq(plain.balanceOf(thief), 50 * E, "thief: today's NORET limit");
        assertEq(thief.balance, 1 * E, "thief: today's ETH limit");
        assertEq(usd.balanceOf(rescue), 900 * E);
        assertEq(plain.balanceOf(rescue), 450 * E);
        assertEq(rescue.balance, 9 * E);
        vm.prank(everyday);
        vm.expectRevert(TwoLocks.NotEveryday.selector);
        wallet.spend(address(usd), thief, 1);
    }

    // ---------------------------------------------------------------- factory

    function test_factoryPredictsAddress() public {
        address[] memory t = new address[](0);
        uint256[] memory l = new uint256[](0);
        address p = factory.predict(address(this), everyday, keys.pubSeed(), keys.root(), t, l, bytes32(uint256(9)));
        TwoLocks w = factory.create(everyday, keys.pubSeed(), keys.root(), t, l, bytes32(uint256(9)));
        assertEq(address(w), p);
    }

    function test_constructorRejectsZeroKeys() public {
        address[] memory t = new address[](0);
        uint256[] memory l = new uint256[](0);
        bytes32 r = keys.root();
        vm.expectRevert(TwoLocks.ZeroKey.selector);
        new TwoLocks(everyday, bytes32(0), r, t, l);
    }

    // ---------------------------------------------------------------- fuzz

    function testFuzz_everydayNeverExceedsLimit(uint256 a, uint256 b) public {
        a = bound(a, 0, 200 * E);
        b = bound(b, 0, 200 * E);
        vm.startPrank(everyday);
        bool okA;
        bool okB;
        try wallet.spend(address(usd), shop, a) { okA = true; } catch {}
        try wallet.spend(address(usd), shop, b) { okB = true; } catch {}
        vm.stopPrank();
        assertLe(usd.balanceOf(shop), 100 * E);
        assertEq(okA, a <= 100 * E);
        if (okA) assertEq(okB, a + b <= 100 * E);
    }

    function testFuzz_anyChangedDigestFails(uint256 amount, uint8 bit) public {
        amount = bound(amount, 1, 1000 * E);
        bytes memory params = abi.encode(address(usd), shop, amount);
        bytes32 digest = wallet.digestOf(TwoLocks.Action.Send, params, 0);
        bytes32 other = digest ^ bytes32(uint256(1) << bit);
        bytes32[67] memory sig = keys.sign(0, other); // a signature for a digest one bit away
        bytes32[8] memory path = keys.path(0);
        vm.expectRevert(TwoLocks.BadSignature.selector);
        wallet.backup(TwoLocks.Action.Send, params, 0, sig, path);
    }

    function testFuzz_tamperedSignatureFails(uint8 part, bytes32 noise) public {
        vm.assume(noise != bytes32(0));
        bytes memory params = abi.encode(address(usd), shop, 1 * E);
        (bytes32[67] memory sig, bytes32[8] memory path) = signed(TwoLocks.Action.Send, params, 0);
        sig[part % 67] ^= noise;
        vm.expectRevert(TwoLocks.BadSignature.selector);
        wallet.backup(TwoLocks.Action.Send, params, 0, sig, path);
    }
}
