// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Test} from "forge-std/Test.sol";
import {Base, MockToken} from "./Helpers.sol";
import {TwoLocks} from "../src/TwoLocks.sol";

/// Drives the wallet with everything the everyday key (or a thief holding it) can do, plus anyone else poking at it.
contract EverydayHandler is Test {
    TwoLocks public w;
    address public everyday;
    address[3] public tokens;
    mapping(address => mapping(uint256 => uint256)) public outflow; // token => UTC day => moved by the everyday key
    mapping(address => uint256) public startLimit;
    uint256[] public days_;
    mapping(uint256 => bool) seen;
    address sink = makeAddr("sink");

    constructor(TwoLocks w_, address everyday_, address[3] memory tokens_) {
        w = w_;
        everyday = everyday_;
        tokens = tokens_;
        for (uint256 i; i < 3; ++i) startLimit[tokens_[i]] = w_.limit(tokens_[i]);
    }

    function spend(uint256 t, uint256 amount) external {
        address token = tokens[t % 3];
        amount = bound(amount, 0, 300 ether);
        uint256 d = block.timestamp / 1 days;
        vm.prank(everyday);
        try w.spend(token, sink, amount) {
            outflow[token][d] += amount;
            if (!seen[d]) { seen[d] = true; days_.push(d); }
        } catch {}
    }

    function lower(uint256 t, uint256 to) external {
        vm.prank(everyday);
        try w.lowerLimit(tokens[t % 3], to) {} catch {}
    }

    function tryRaise(uint256 t, uint256 to) external {
        vm.prank(everyday);
        try w.lowerLimit(tokens[t % 3], to) {} catch {}
    }

    function strangerSpends(uint256 t, uint256 amount, address who) external {
        vm.assume(who != everyday);
        vm.prank(who);
        try w.spend(tokens[t % 3], who, amount) { revert("stranger spent"); } catch {}
    }

    function forgedBackup(uint8 action, uint64 index, bytes32 noise) external {
        bytes32[67] memory sig;
        bytes32[8] memory path;
        for (uint256 i; i < 67; ++i) sig[i] = keccak256(abi.encode(noise, i));
        vm.prank(everyday);
        try w.backup(TwoLocks.Action(action % 6), abi.encode(everyday), index, sig, path) { revert("forged backup"); } catch {}
    }

    function wait(uint256 secs) external {
        vm.warp(block.timestamp + bound(secs, 0, 2 days));
    }

    function dayCount() external view returns (uint256) {
        return days_.length;
    }
}

contract InvariantTest is Base {
    EverydayHandler h;
    bytes32 root0;

    function setUp() public {
        setUpWallet(1);
        vm.deal(address(wallet), 1000 ether);
        usd.mint(address(wallet), 1_000_000 ether);
        plain.mint(address(wallet), 1_000_000 ether);
        h = new EverydayHandler(wallet, everyday, [address(0), address(usd), address(plain)]);
        root0 = wallet.root();
        targetContract(address(h));
    }

    /// The everyday key never moves more than the daily limit of a token in one UTC day.
    function invariant_everydayNeverExceedsDailyLimit() public view {
        address[3] memory t = [address(0), address(usd), address(plain)];
        for (uint256 i; i < h.dayCount(); ++i) {
            uint256 d = h.days_(i);
            for (uint256 k; k < 3; ++k) assertLe(h.outflow(t[k], d), h.startLimit(t[k]));
        }
    }

    /// Limits only ever go down without the backup key.
    function invariant_limitsNeverRise() public view {
        assertLe(wallet.limit(address(usd)), 100 ether);
        assertLe(wallet.limit(address(plain)), 50 ether);
        assertLe(wallet.limit(address(0)), 1 ether);
    }

    /// The backup key set and its floor cannot be touched without a backup signature.
    function invariant_backupUntouched() public view {
        assertEq(wallet.root(), root0);
        assertEq(wallet.nextIndex(), 0);
        assertEq(wallet.everyday(), everyday);
    }
}
