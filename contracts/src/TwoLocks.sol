// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {WotsVerifier, MerkleTree} from "./WotsVerifier.sol";

/// @title TwoLocks
/// @notice A wallet with two keys. The everyday key (a normal Ethereum key, ECDSA) may send up to a daily limit per token
/// per UTC day. The backup key is a set of 256 hash-based one-time keys (WOTS+ over keccak256) under one Merkle root:
/// it is needed to send more, raise a limit, replace the everyday key, replace the backup itself, record a drill, or
/// break glass. No owner, no admin, no upgrade, no fee. Not audited.
///
/// One-time keys: the contract keeps a floor, `nextIndex`. A backup call is signed with key `index >= nextIndex`, and in
/// the same call the floor moves to `index + 1`, so that key (and every key below it) can never verify again. The signed
/// digest binds chain id, wallet, key index, key set (root), action and parameters, so a signature cannot be replayed
/// here, on another wallet or on another chain. Keys may be skipped on purpose: after a restore from backup the client
/// jumps ahead, so a signature that an old device made but never sent cannot meet a second one from the same key.
///
/// Once a backup signature is valid the key is always used up, even if the action itself fails (for example a send
/// larger than the balance). The client therefore never has to sign a second, different message with the same key.
/// The one exception is a failure caused by too little gas: then the whole call reverts, nothing is used up and the
/// identical signed call can be sent again by anyone.
contract TwoLocks {
    enum Action {
        Drill, //           params: empty                                  records the drill time, nothing moves
        Send, //            params: abi.encode(address token, address to, uint256 amount)    no daily limit
        SetLimit, //        params: abi.encode(address token, uint256 newLimit)             raise or lower
        ReplaceEveryday, // params: abi.encode(address newEveryday)                         address(0) freezes it
        BreakGlass, //      params: abi.encode(address to, address[] tokens)  retire everyday key, move everything
        ReplaceBackup //    params: abi.encode(bytes32 newPubSeed, bytes32 newRoot)  new key set, floor back to 0
    }

    bytes32 public constant DOMAIN = keccak256("TWOLOCKS/v1");
    address public constant ETH = address(0);
    uint256 public constant KEYS = 256; // 2^8 leaves
    uint256 public constant MAX_SWEEP = 32;
    /// Gas cap for each transfer a backup action makes, so a hostile token or recipient cannot eat all the gas and
    /// make an honest call look like a relayer's out-of-gas trick (see `backup`).
    uint256 public constant CALL_GAS = 300_000;
    /// Gas that must be left before each such transfer: the cap itself (the EVM hands on at most 63/64 of what is left),
    /// a balance read, and the bookkeeping after it. With less, the whole backup call reverts and no key is used up.
    uint256 internal constant STEP_GAS = 400_000;

    address public everyday;
    bytes32 public pubSeed;
    bytes32 public root; // Merkle root of the 256 one-time public keys
    uint64 public nextIndex; // lowest key index that may still sign (goes up, never down, until ReplaceBackup)
    uint64 public lastDrill; // timestamp of the last on-chain drill, 0 = never
    uint64 public createdAt;
    mapping(address token => uint256) public limit;
    mapping(address token => mapping(uint256 day => uint256)) public spent;
    mapping(bytes32 root => bool) public usedRoot; // every key set this wallet ever trusted; none can come back

    bool private transient locked;

    event EverydaySpend(address indexed token, address indexed to, uint256 amount, uint256 day, uint256 spentToday);
    event LimitSet(address indexed token, uint256 oldLimit, uint256 newLimit, bool byBackup);
    event BackupUsed(uint64 indexed index, Action action, bytes32 digest);
    event ActionFailed(uint64 indexed index, Action action, bytes reason);
    event Drilled(uint64 indexed index, uint64 at);
    event EverydayReplaced(address oldKey, address newKey);
    event BackupReplaced(bytes32 oldRoot, bytes32 newRoot, bytes32 newPubSeed);
    event GlassBroken(address indexed to, address oldEveryday);
    event Swept(address indexed token, address indexed to, uint256 amount, bool ok);
    event Received(address indexed from, uint256 amount);

    error NotEveryday();
    error OverDailyLimit(address token, uint256 day, uint256 spentToday, uint256 limit);
    error NotLower(uint256 current, uint256 requested);
    error UsedKey(uint64 nextIndex, uint64 given);
    error BadSignature();
    error KeysExhausted();
    error ZeroKey();
    error TransferFailed();
    error Locked();
    error OnlySelf();
    error OutOfGas();
    error Mismatch();
    error RootUsedBefore();
    error ZeroRecipient();

    modifier lock() {
        if (locked) revert Locked();
        locked = true;
        _;
        locked = false;
    }

    constructor(address everyday_, bytes32 pubSeed_, bytes32 root_, address[] memory tokens, uint256[] memory limits) {
        if (root_ == bytes32(0) || pubSeed_ == bytes32(0)) revert ZeroKey();
        if (tokens.length != limits.length) revert Mismatch();
        everyday = everyday_;
        pubSeed = pubSeed_;
        root = root_;
        usedRoot[root_] = true;
        createdAt = uint64(block.timestamp);
        for (uint256 i; i < tokens.length; ++i) {
            limit[tokens[i]] = limits[i];
            emit LimitSet(tokens[i], 0, limits[i], true);
        }
    }

    receive() external payable {
        emit Received(msg.sender, msg.value);
    }

    // ------------------------------------------------------------------ everyday key

    /// @notice Send `amount` of `token` (address(0) = ETH). Only the everyday key, only within today's limit.
    function spend(address token, address to, uint256 amount) external lock {
        if (msg.sender != everyday || msg.sender == address(0)) revert NotEveryday();
        uint256 d = today();
        uint256 s = spent[token][d] + amount;
        if (s > limit[token]) revert OverDailyLimit(token, d, spent[token][d], limit[token]);
        spent[token][d] = s;
        emit EverydaySpend(token, to, amount, d, s);
        if (!_send(token, to, amount, gasleft())) revert TransferFailed();
    }

    /// @notice Lower a limit at once. The everyday key can only lower; raising needs the backup key.
    function lowerLimit(address token, uint256 newLimit) external {
        if (msg.sender != everyday || msg.sender == address(0)) revert NotEveryday();
        uint256 old = limit[token];
        if (newLimit >= old) revert NotLower(old, newLimit);
        limit[token] = newLimit;
        emit LimitSet(token, old, newLimit, false);
    }

    // ------------------------------------------------------------------ backup key

    /// @notice The 32 bytes one-time key `index` signs.
    function digestOf(Action action, bytes calldata params, uint64 index) public view returns (bytes32) {
        return keccak256(abi.encode(DOMAIN, block.chainid, address(this), index, root, uint8(action), keccak256(params)));
    }

    /// @notice Anyone may submit (a fresh gas wallet works); only a valid signature by an unused one-time key counts.
    function backup(Action action, bytes calldata params, uint64 index, bytes32[67] calldata sig, bytes32[8] calldata path)
        external
        lock
    {
        uint64 floor = nextIndex;
        if (index < floor) revert UsedKey(floor, index);
        if (index >= KEYS) revert KeysExhausted();
        bytes32 digest = digestOf(action, params, index);
        bytes32 leaf = WotsVerifier.leafFromSig(digest, sig, pubSeed, index);
        if (MerkleTree.rootFrom(leaf, index, path) != root) revert BadSignature();

        // the key is used up here, before anything moves
        nextIndex = index + 1;
        emit BackupUsed(index, action, digest);

        uint256 g = gasleft();
        try this.run(action, params) {}
        catch (bytes memory reason) {
            // a relayer who sends too little gas must not be able to burn the key: then the whole call reverts
            if (gasleft() <= g / 63 || (reason.length == 4 && bytes4(reason) == OutOfGas.selector)) revert OutOfGas();
            emit ActionFailed(index, action, reason);
        }
    }

    /// @notice Executes a verified backup action. Callable only by this contract from `backup`.
    function run(Action action, bytes calldata params) external {
        if (msg.sender != address(this)) revert OnlySelf();
        if (action == Action.Drill) {
            lastDrill = uint64(block.timestamp);
            emit Drilled(nextIndex - 1, lastDrill);
        } else if (action == Action.Send) {
            (address token, address to, uint256 amount) = abi.decode(params, (address, address, uint256));
            if (to == address(0)) revert ZeroRecipient();
            _needGas();
            if (!_send(token, to, amount, CALL_GAS)) revert TransferFailed();
        } else if (action == Action.SetLimit) {
            (address token, uint256 newLimit) = abi.decode(params, (address, uint256));
            emit LimitSet(token, limit[token], newLimit, true);
            limit[token] = newLimit;
        } else if (action == Action.ReplaceEveryday) {
            address n = abi.decode(params, (address));
            emit EverydayReplaced(everyday, n);
            everyday = n;
        } else if (action == Action.BreakGlass) {
            (address to, address[] memory tokens) = abi.decode(params, (address, address[]));
            if (tokens.length > MAX_SWEEP) revert Mismatch();
            if (to == address(0)) revert ZeroRecipient();
            address old = everyday;
            everyday = address(0);
            emit GlassBroken(to, old);
            for (uint256 i; i < tokens.length; ++i) {
                _needGas();
                (bool okB, bytes memory b) = tokens[i].staticcall{gas: 50_000}(abi.encodeWithSelector(0x70a08231, address(this)));
                uint256 bal = okB && b.length >= 32 ? abi.decode(b, (uint256)) : 0;
                if (bal == 0) continue;
                emit Swept(tokens[i], to, bal, _send(tokens[i], to, bal, CALL_GAS)); // one bad token never blocks the rest
            }
            uint256 eth = address(this).balance;
            if (eth > 0) {
                _needGas();
                emit Swept(ETH, to, eth, _send(ETH, to, eth, CALL_GAS));
            }
        } else {
            (bytes32 ps, bytes32 r) = abi.decode(params, (bytes32, bytes32));
            if (ps == bytes32(0) || r == bytes32(0)) revert ZeroKey();
            // the floor starts again at 0 below, so a set that was used before would revive its spent signatures
            if (usedRoot[r]) revert RootUsedBefore();
            usedRoot[r] = true;
            emit BackupReplaced(root, r, ps);
            pubSeed = ps;
            root = r;
            nextIndex = 0;
        }
    }

    // ------------------------------------------------------------------ views

    function today() public view returns (uint256) {
        return block.timestamp / 1 days;
    }

    function remainingToday(address token) external view returns (uint256) {
        uint256 s = spent[token][today()];
        uint256 l = limit[token];
        return s >= l ? 0 : l - s;
    }

    function state()
        external
        view
        returns (address everyday_, bytes32 pubSeed_, bytes32 root_, uint64 nextIndex_, uint64 lastDrill_, uint64 createdAt_)
    {
        return (everyday, pubSeed, root, nextIndex, lastDrill, createdAt);
    }

    // ------------------------------------------------------------------ internal

    function _needGas() internal view {
        if (gasleft() < STEP_GAS) revert OutOfGas();
    }

    /// ETH or ERC-20 (also tokens that return nothing). Returns false instead of reverting.
    function _send(address token, address to, uint256 amount, uint256 gas) internal returns (bool ok) {
        if (amount == 0) return true;
        if (token == ETH) {
            (ok,) = to.call{value: amount, gas: gas}("");
            return ok;
        }
        if (token.code.length == 0) return false;
        bytes memory r;
        (ok, r) = token.call{gas: gas}(abi.encodeWithSelector(0xa9059cbb, to, amount));
        if (ok && r.length > 0) ok = r.length >= 32 && abi.decode(r, (uint256)) == 1;
    }
}

/// @notice Deploys TwoLocks wallets at predictable addresses. Holds nothing, has no owner and takes no fee.
contract TwoLocksFactory {
    event Created(address indexed wallet, address indexed everyday, bytes32 root);

    function create(address everyday, bytes32 pubSeed, bytes32 root, address[] calldata tokens, uint256[] calldata limits, bytes32 salt)
        external
        returns (TwoLocks w)
    {
        w = new TwoLocks{salt: _salt(msg.sender, salt)}(everyday, pubSeed, root, tokens, limits);
        emit Created(address(w), everyday, root);
    }

    function predict(address creator, address everyday, bytes32 pubSeed, bytes32 root, address[] calldata tokens, uint256[] calldata limits, bytes32 salt)
        external
        view
        returns (address)
    {
        bytes memory init = abi.encodePacked(type(TwoLocks).creationCode, abi.encode(everyday, pubSeed, root, tokens, limits));
        return address(uint160(uint256(keccak256(abi.encodePacked(bytes1(0xff), address(this), _salt(creator, salt), keccak256(init))))));
    }

    function _salt(address creator, bytes32 salt) internal pure returns (bytes32) {
        return keccak256(abi.encode(creator, salt));
    }
}
