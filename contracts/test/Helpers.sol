// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Test} from "forge-std/Test.sol";
import {TwoLocks, TwoLocksFactory} from "../src/TwoLocks.sol";

/// Independent Solidity reference of the backup key derivation (lib/keys.mjs), written plainly for tests.
library Keys {
    function pubSeed(bytes32 seed, uint256 chainId, uint32 account) internal pure returns (bytes32) {
        return keccak256(abi.encodePacked("TWOLOCKS-PUB/v1", seed, uint64(chainId), account));
    }

    function sk(bytes32 seed, uint256 chainId, uint32 account, uint256 index, uint256 i) internal pure returns (bytes32) {
        bytes32 ks = keccak256(abi.encodePacked("TWOLOCKS-KEY/v1", seed, uint64(chainId), account, uint32(index)));
        return keccak256(abi.encodePacked(ks, uint8(i)));
    }

    function walk(bytes32 x, uint256 lf, uint256 i, uint256 from, uint256 to, bytes32 ps) internal pure returns (bytes32) {
        for (uint256 j = from; j < to; ++j) {
            bytes32 m = keccak256(abi.encode(ps, (lf << 16) | (i << 8) | j));
            x = keccak256(abi.encode(ps, x ^ m));
        }
        return x;
    }

    function digits(bytes32 h) internal pure returns (uint8[67] memory d) {
        uint256 csum;
        for (uint256 i; i < 64; ++i) {
            d[i] = uint8((uint256(h) >> (252 - 4 * i)) & 0xf);
            csum += 15 - d[i];
        }
        d[64] = uint8((csum >> 8) & 0xf);
        d[65] = uint8((csum >> 4) & 0xf);
        d[66] = uint8(csum & 0xf);
    }

    function leaf(bytes32 seed, uint256 chainId, uint32 account, uint256 index) internal pure returns (bytes32) {
        bytes32 ps = pubSeed(seed, chainId, account);
        bytes32[67] memory pk;
        for (uint256 i; i < 67; ++i) pk[i] = walk(sk(seed, chainId, account, index, i), index, i, 0, 15, ps);
        return keccak256(abi.encodePacked(ps, pk));
    }

    function sign(bytes32 seed, uint256 chainId, uint32 account, uint256 index, bytes32 digest)
        internal
        pure
        returns (bytes32[67] memory sig)
    {
        bytes32 ps = pubSeed(seed, chainId, account);
        uint8[67] memory d = digits(digest);
        for (uint256 i; i < 67; ++i) sig[i] = walk(sk(seed, chainId, account, index, i), index, i, 0, d[i], ps);
    }
}

/// A test key set: 256 leaves, the first `real` are real one-time keys, the rest are filler hashes (they can never
/// sign). Building all 256 real keys in Solidity is slow; the cross test with the JS SDK uses a full real set.
contract KeySet {
    bytes32 public seed;
    uint256 public chainId;
    uint32 public account;
    bytes32[256] public leaves;
    bytes32 public root;

    constructor(bytes32 seed_, uint256 chainId_, uint32 account_, uint256 real) {
        seed = seed_;
        chainId = chainId_;
        account = account_;
        for (uint256 k; k < 256; ++k) {
            leaves[k] = k < real ? Keys.leaf(seed_, chainId_, account_, k) : keccak256(abi.encode("filler", seed_, k));
        }
        bytes32[256] memory lvl = leaves;
        for (uint256 n = 256; n > 1; n /= 2) {
            for (uint256 k; k < n / 2; ++k) lvl[k] = keccak256(abi.encodePacked(lvl[2 * k], lvl[2 * k + 1]));
        }
        root = lvl[0];
    }

    function pubSeed() external view returns (bytes32) {
        return Keys.pubSeed(seed, chainId, account);
    }

    function path(uint256 index) external view returns (bytes32[8] memory p) {
        bytes32[256] memory lvl = leaves;
        uint256 n = 256;
        for (uint256 h; h < 8; ++h) {
            p[h] = lvl[(index >> h) ^ 1];
            for (uint256 k; k < n / 2; ++k) lvl[k] = keccak256(abi.encodePacked(lvl[2 * k], lvl[2 * k + 1]));
            n /= 2;
        }
    }

    function sign(uint256 index, bytes32 digest) external view returns (bytes32[67] memory) {
        return Keys.sign(seed, chainId, account, index, digest);
    }
}

contract MockToken {
    string public symbol;
    uint8 public constant decimals = 18;
    bool public returnsNothing;
    bool public broken;
    mapping(address => uint256) public balanceOf;

    constructor(string memory s, bool noReturn) {
        symbol = s;
        returnsNothing = noReturn;
    }

    function mint(address to, uint256 a) external {
        balanceOf[to] += a;
    }

    function breakIt() external {
        broken = true;
    }

    function transfer(address to, uint256 a) external returns (bool) {
        require(!broken, "broken token");
        require(balanceOf[msg.sender] >= a, "balance");
        balanceOf[msg.sender] -= a;
        balanceOf[to] += a;
        if (returnsNothing) assembly { return(0, 0) }
        return true;
    }
}

abstract contract Base is Test {
    TwoLocksFactory factory;
    TwoLocks wallet;
    KeySet keys;
    MockToken usd;
    MockToken plain;
    address everyday;
    uint256 everydayPk;
    address relayer = makeAddr("relayer");
    address shop = makeAddr("shop");
    address rescue = makeAddr("rescue");
    uint256 constant E = 1 ether;

    function setUpWallet(uint256 real) internal {
        vm.warp(1_798_000_000); // 2026-12-23 UTC
        (everyday, everydayPk) = makeAddrAndKey("everyday");
        keys = new KeySet(keccak256("unit test seed"), block.chainid, 0, real);
        usd = new MockToken("USDX", false);
        plain = new MockToken("NORET", true);
        factory = new TwoLocksFactory();
        address[] memory t = new address[](3);
        uint256[] memory l = new uint256[](3);
        (t[0], l[0]) = (address(0), 1 * E);
        (t[1], l[1]) = (address(usd), 100 * E);
        (t[2], l[2]) = (address(plain), 50 * E);
        wallet = factory.create(everyday, keys.pubSeed(), keys.root(), t, l, bytes32(0));
        vm.deal(address(wallet), 10 * E);
        usd.mint(address(wallet), 1000 * E);
        plain.mint(address(wallet), 500 * E);
    }

    function signed(TwoLocks.Action a, bytes memory params, uint64 index)
        internal
        view
        returns (bytes32[67] memory sig, bytes32[8] memory path)
    {
        sig = keys.sign(index, wallet.digestOf(a, params, index));
        path = keys.path(index);
    }

    function doBackup(TwoLocks.Action a, bytes memory params, uint64 index) internal {
        (bytes32[67] memory sig, bytes32[8] memory path) = signed(a, params, index);
        vm.prank(relayer);
        wallet.backup(a, params, index, sig, path);
    }
}
