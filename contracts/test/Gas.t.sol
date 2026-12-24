// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Base} from "./Helpers.sol";
import {TwoLocks} from "../src/TwoLocks.sol";

/// Gas table, written to data/gas.json (local test EVM, not a live chain).
contract GasTest is Base {
    string json = "gas";
    string out;

    function setUp() public {
        setUpWallet(8);
    }

    function measureBackup(string memory name, TwoLocks.Action a, bytes memory params, uint64 index) internal {
        (bytes32[67] memory sig, bytes32[8] memory path) = signed(a, params, index);
        uint256 g = gasleft();
        wallet.backup(a, params, index, sig, path);
        out = vm.serializeUint(json, name, g - gasleft());
    }

    function test_gasTable() public {
        address[] memory t = new address[](0);
        uint256[] memory l = new uint256[](0);
        bytes32 ps = keys.pubSeed();
        bytes32 r = keys.root();
        uint256 g = gasleft();
        factory.create(everyday, ps, r, t, l, bytes32(uint256(5)));
        out = vm.serializeUint(json, "create wallet (factory, no limits)", g - gasleft());

        vm.prank(everyday);
        g = gasleft();
        wallet.spend(address(usd), shop, 1 ether);
        out = vm.serializeUint(json, "everyday spend ERC-20 (first today)", g - gasleft());
        vm.prank(everyday);
        g = gasleft();
        wallet.spend(address(usd), shop, 1 ether);
        out = vm.serializeUint(json, "everyday spend ERC-20 (again today)", g - gasleft());
        vm.prank(everyday);
        g = gasleft();
        wallet.lowerLimit(address(usd), 10 ether);
        out = vm.serializeUint(json, "everyday lower limit", g - gasleft());

        measureBackup("backup drill (on-chain)", TwoLocks.Action.Drill, "", 0);
        measureBackup("backup send ERC-20", TwoLocks.Action.Send, abi.encode(address(usd), shop, 500 ether), 1);
        measureBackup("backup raise limit", TwoLocks.Action.SetLimit, abi.encode(address(usd), 200 ether), 2);
        measureBackup("backup replace everyday key", TwoLocks.Action.ReplaceEveryday, abi.encode(everyday), 3);
        address[] memory toks = new address[](2);
        (toks[0], toks[1]) = (address(usd), address(plain));
        measureBackup("break glass (ETH + 2 tokens)", TwoLocks.Action.BreakGlass, abi.encode(rescue, toks), 4);
        vm.writeJson(out, "../data/gas.json");
    }
}
