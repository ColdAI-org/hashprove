// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.28;

import {AntHill, AntsMine} from "../contracts/AntsMine.sol";
import {AntsVote} from "../contracts/AntsVote.sol";
import {HashProve} from "../contracts/HashProve.sol";
import {IHederaTokenService} from "../contracts/IHederaTokenService.sol";
import {FlashProveZKVerifier} from "../contracts/vendor/flashprove-onchain/zk/FlashProveZKVerifier.sol";
import {YesVerifier} from "./HashProve.t.sol";

interface Vm {
    function expectEmit(bool, bool, bool, bool, address) external;
    function readFileBinary(string calldata) external view returns (bytes memory);
    function readFile(string calldata) external view returns (string memory);
    function parseJsonBytes32(string calldata, string calldata) external pure returns (bytes32);
    function parseJsonBytes(string calldata, string calldata) external pure returns (bytes memory);
    function prank(address) external;
    function deal(address, uint256) external;
    function etch(address, bytes calldata) external;
    function store(address, bytes32, bytes32) external;
    function load(address, bytes32) external view returns (bytes32);
    function chainId(uint256) external;
    function expectRevert() external;
    function expectRevert(bytes4) external;
    function expectRevert(bytes calldata) external;
    function warp(uint256) external;
    function record() external;
    function accesses(address) external returns (bytes32[] memory reads, bytes32[] memory writes);
}

/// Hands over HBAR without calling the receiver, as Hedera's token service does with its change.
contract Change {
    constructor(address payable to) payable {
        selfdestruct(to);
    }
}

/// Hedera's token service, as far as AntsMine can tell. It takes a fee, keeps its own keys and knows who is associated.
contract FakeTokenService {
    struct Token {
        IHederaTokenService.HederaToken info;
        int32 decimals;
        int64 supply;
        mapping(address => int64) balance;
        mapping(address => bool) associated;
    }

    uint256 public constant FEE = 20e8; // in tinybars: contracts on Hedera never see weibars
    address public last;
    mapping(address => Token) private _tokens;
    mapping(address => bool) private _noAccount;
    bool private _busy;

    function createFungibleToken(
        IHederaTokenService.HederaToken memory t,
        int64 initialSupply,
        int32 decimals
    ) external payable returns (int64, address) {
        if (msg.value < FEE) return (9, address(0)); // INSUFFICIENT_TX_FEE
        last = address(uint160(0x1000) + uint160(last) % 0x1000 + 1);
        Token storage n = _tokens[last];
        n.info.name = t.name;
        n.info.symbol = t.symbol;
        n.info.memo = t.memo;
        n.info.treasury = t.treasury;
        n.info.tokenSupplyType = t.tokenSupplyType;
        n.info.maxSupply = t.maxSupply;
        n.info.freezeDefault = t.freezeDefault;
        n.info.expiry = t.expiry;
        for (uint256 i; i < t.tokenKeys.length; i++) {
            n.info.tokenKeys.push(t.tokenKeys[i]);
        }
        n.decimals = decimals;
        n.supply = initialSupply;
        n.balance[t.treasury] = initialSupply;
        n.associated[t.treasury] = true;
        new Change{value: msg.value - FEE}(payable(msg.sender));
        return (22, last);
    }

    function mintToken(address token, int64 amount, bytes[] memory)
        external
        returns (int64, int64, int64[] memory)
    {
        Token storage t = _tokens[token];
        if (t.info.treasury == address(0)) return (167, 0, new int64[](0)); // INVALID_TOKEN_ID
        if (t.info.tokenKeys[0].keyType != 16 || msg.sender != t.info.tokenKeys[0].key.contractId) {
            return (7, 0, new int64[](0)); // INVALID_SIGNATURE
        }
        if (_busy) return (366, 0, new int64[](0)); // THROTTLED_AT_CONSENSUS
        if (t.supply + amount > t.info.maxSupply) return (236, 0, new int64[](0)); // TOKEN_MAX_SUPPLY_REACHED
        t.supply += amount;
        t.balance[t.info.treasury] += amount;
        return (22, t.supply, new int64[](0));
    }

    function transferToken(address token, address from, address to, int64 amount) external returns (int64) {
        Token storage t = _tokens[token];
        if (msg.sender != from && msg.sender != token) return 7;
        if (!t.associated[to]) return 184; // TOKEN_NOT_ASSOCIATED_TO_ACCOUNT
        if (t.balance[from] < amount) return 178; // INSUFFICIENT_TOKEN_BALANCE
        t.balance[from] -= amount;
        t.balance[to] += amount;
        return 22;
    }

    function isFrozen(address token, address account) external view returns (int64, bool) {
        if (_tokens[token].info.treasury == address(0)) return (167, false);
        if (_noAccount[account]) {
            // The real service answers a call with a code, and fails a read-only one without a word.
            if (account != address(0x999999)) return (15, false); // INVALID_ACCOUNT_ID
            assembly {
                revert(0, 0)
            }
        }
        return (22, false);
    }

    function associate(address token, address account) external returns (uint256) {
        if (_busy) return 366;
        _tokens[token].associated[account] = true;
        return 22;
    }

    function dissociate(address token, address account) external {
        _tokens[token].associated[account] = false;
    }

    /// Ants that nobody had to mine.
    function give(address token, address account, int64 amount) external {
        _tokens[token].associated[account] = true;
        _tokens[token].balance[account] += amount;
        _tokens[token].supply += amount;
    }

    function forget(address account) external {
        _noAccount[account] = true;
    }

    function setBusy(bool busy) external {
        _busy = busy;
    }

    function balanceOf(address token, address account) external view returns (uint256) {
        return uint64(_tokens[token].balance[account]);
    }

    function supplyOf(address token) external view returns (uint256) {
        return uint64(_tokens[token].supply);
    }

    function infoOf(address token) external view returns (IHederaTokenService.HederaToken memory, int32) {
        return (_tokens[token].info, _tokens[token].decimals);
    }
}

/// What stands at a token's address: ERC-20, and `associate` (HIP-719). It fails with the token service's code.
contract FakeToken {
    FakeTokenService private constant HTS = FakeTokenService(address(0x167));
    mapping(address owner => mapping(address spender => uint256)) public allowance;

    function associate() external returns (uint256) {
        return HTS.associate(address(this), msg.sender);
    }

    function totalSupply() external view returns (uint256) {
        return HTS.supplyOf(address(this));
    }

    function balanceOf(address account) external view returns (uint256) {
        return HTS.balanceOf(address(this), account);
    }

    function approve(address spender, uint256 amount) external returns (bool) {
        allowance[msg.sender][spender] = amount;
        return true;
    }

    function transfer(address to, uint256 amount) external returns (bool) {
        return _move(msg.sender, to, amount);
    }

    function transferFrom(address from, address to, uint256 amount) external returns (bool) {
        if (allowance[from][msg.sender] < amount) _fail(292); // SPENDER_DOES_NOT_HAVE_ALLOWANCE
        allowance[from][msg.sender] -= amount;
        return _move(from, to, amount);
    }

    function _move(address from, address to, uint256 amount) private returns (bool) {
        int64 code = HTS.transferToken(address(this), from, to, int64(uint64(amount)));
        if (code != 22) _fail(uint64(code));
        return true;
    }

    function _fail(uint256 code) private pure {
        assembly {
            mstore(0, code)
            revert(0, 32)
        }
    }
}

/// Hedera's exchange rate contract: 30,000 HBAR for 141,360 cents, as when this was written, unless told otherwise.
contract FakeRates {
    uint256 private _cents;

    function tinycentsToTinybars(uint256 tinycents) external view returns (uint256) {
        return tinycents * 30_000 / (_cents == 0 ? 141_360 : _cents);
    }
}

/// A wallet that can refuse money, use up all the gas that it gets, or ask for more while it is being paid.
contract MoodyWallet {
    uint256 public mood;

    function set(uint256 mood_) external {
        mood = mood_;
    }

    receive() external payable {
        if (mood == 1) revert();
        while (mood == 2) {}
        if (mood == 3) AntsMine(msg.sender).payCommission();
    }
}

contract AntsMineTest {
    Vm private constant vm = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));
    FakeTokenService private constant HTS = FakeTokenService(address(0x167));
    uint256 private constant NOON = 1_800_014_400; // a day's noon, so "now" is never a midnight by accident
    uint256 private constant OPEN = NOON - 12 hours + 8 days;
    bytes32 private constant PROGRAM = keccak256("a program that checks single replies");
    bytes32 private constant PROGRAM2 = keccak256("a program that checks batches");
    bytes32 private constant MODEL = keccak256("ann's model");
    bytes32 private constant MODEL2 = keccak256("bob's model");
    bytes32 private constant OUT = keccak256("output");
    address private constant ANN = address(0xA11);
    address private constant BOB = address(0xB0B);
    address private constant EVE = address(0xE7E);
    address private constant WALLET = address(0x3A11E7);
    address private constant TEAM = address(0x7EA);

    HashProve private hp;
    AntsMine private mine;
    address private ants;
    uint256 private nonce;
    uint256 private due;

    function setUp() public {
        vm.chainId(295);
        vm.warp(NOON);
        vm.etch(address(0x167), type(FakeTokenService).runtimeCode);
        vm.etch(address(0x168), type(FakeRates).runtimeCode);
        for (uint160 i = 1; i < 9; i++) {
            vm.etch(address(0x1000 + i), type(FakeToken).runtimeCode);
        }
        vm.deal(EVE, 1 ether);
        vm.deal(WALLET, 1);
        vm.deal(TEAM, 1);
        hp = new HashProve(new YesVerifier());
        mine = new AntsMine{value: 30e8}(hp, both(), TEAM, OPEN, WALLET, "hcs://1/0.0.1234567");
        ants = mine.token();
        due = mine.commission();
        HTS.associate(ants, ANN);
        HTS.associate(ants, BOB);
    }

    receive() external payable {}

    // ------------------------------------------------------------------------------------------- tools

    /// FlashProve 0.16 with YES alone, and FlashProve 2 with WITHIN LIMITS too.
    function both() private pure returns (AntsVote.Version[] memory v) {
        v = new AntsVote.Version[](2);
        v[0] = AntsVote.Version(PROGRAM, 2, 0);
        v[1] = AntsVote.Version(PROGRAM2, 6, 0);
    }

    function bundle(bytes32 commitment, uint8 verdict, uint16 callStatus, bytes32 input, bytes32 output)
        private
        pure
        returns (bytes memory)
    {
        bytes memory pv = abi.encodePacked(
            bytes8(0x4650563100010000),
            verdict,
            uint8(0),
            callStatus,
            uint32(0),
            commitment,
            input,
            output,
            bytes16(0)
        );
        return abi.encode(pv, new bytes(356));
    }

    function prove(bytes32 commitment) private returns (bytes32 input) {
        input = keccak256(abi.encode("input", ++nonce));
        address payout = commitment == MODEL ? ANN : commitment == MODEL2 ? BOB : EVE;
        mine.mine{value: due}(commitment, PROGRAM, input, OUT, good(commitment, input), payout);
    }

    function good(bytes32 commitment, bytes32 input) private pure returns (bytes memory) {
        return bundle(commitment, 1, 0, input, OUT);
    }

    function day(uint256 n) private {
        vm.warp(OPEN + n * 1 days + 5 hours);
    }

    function balance(address who) private view returns (uint256) {
        return HTS.balanceOf(ants, who);
    }

    /// What is left for a miner.
    function net(uint256 gross) private pure returns (uint256) {
        return gross - gross / 10_000;
    }

    function eq(uint256 a, uint256 b, string memory what) private pure {
        require(a == b, what);
    }

    // ------------------------------------------------------------------------------------------- the token

    function test_TheTokenHasOneKeyAndNoHolder() public view {
        (IHederaTokenService.HederaToken memory t, int32 decimals) = HTS.infoOf(ants);
        require(
            keccak256(bytes(t.symbol)) == keccak256("ANTS")
                && keccak256(bytes(t.name)) == keccak256("HashProve Ants")
        );
        require(keccak256(bytes(t.memo)) == keccak256("hcs://1/0.0.1234567"), "memo");
        require(
            t.treasury == address(mine) && t.tokenSupplyType && !t.freezeDefault,
            "treasury, finite, not frozen"
        );
        eq(uint64(t.maxSupply), 13_011_983 * 10 ** uint32(decimals), "maximum supply");
        eq(uint32(decimals), 8, "decimals");
        eq(t.tokenKeys.length, 1, "one key");
        eq(t.tokenKeys[0].keyType, 16, "to mint");
        require(t.tokenKeys[0].key.contractId == address(mine), "held by the mine");
        require(
            !t.tokenKeys[0].key.inheritAccountKey && t.tokenKeys[0].key.ed25519.length == 0
                && t.tokenKeys[0].key.ECDSA_secp256k1.length == 0
                && t.tokenKeys[0].key.delegatableContractId == address(0),
            "and by nobody else"
        );
        eq(HTS.supplyOf(ants), 0, "nothing is minted in advance");
        eq(balance(address(mine)), 0, "not even for the mine");
    }

    function test_DeployingItCreatesTheTokenAndReturnsTheChange() public {
        vm.deal(EVE, 100e8);
        vm.prank(EVE);
        vm.expectRevert(abi.encodeWithSelector(AntsMine.TokenService.selector, int64(9)));
        new AntsMine{value: 19e8}(hp, both(), TEAM, OPEN, WALLET, "");
        vm.prank(EVE);
        AntsMine other = new AntsMine{value: 100e8}(hp, both(), TEAM, OPEN, WALLET, "");
        eq(EVE.balance, 80e8, "only the fee is gone");
        eq(address(other).balance, 0, "the mine keeps nothing");
        require(other.token() != ants && HTS.supplyOf(other.token()) == 0, "a token of its own");

        MoodyWallet moody = new MoodyWallet();
        moody.set(1);
        vm.deal(address(moody), 100e8);
        vm.prank(address(moody));
        vm.expectRevert(AntsMine.RefundFailed.selector);
        new AntsMine{value: 100e8}(hp, both(), TEAM, OPEN, WALLET, "");
    }

    // ------------------------------------------------------------------------------------------- the schedule

    function test_RewardsHalveEveryQuarterAndNeverPassTheMaximum() public view {
        eq(mine.pot(0), 7_149_441_208_791, "71,494.41 ANTS on the first day");
        eq(mine.pot(90), mine.pot(0), "the same all quarter");
        uint256 total;
        for (uint256 q; q < 60; q++) {
            uint256 first = mine.pot(q * 91);
            uint256 next = mine.pot((q + 1) * 91);
            require(next * 2 <= first + 1 && next * 2 + 2 > first, "half of it in the next quarter");
            eq(mine.pot(q * 91 + 90), first, "until the last day");
            total += first * 91;
        }
        require(total <= mine.MAX_SUPPLY(), "never more than the maximum");
        require(total > mine.MAX_SUPPLY() - 10_000, "and all of it, but for the rounding");
        eq(mine.pot(50 * 91), 0, "after that, nothing");
        eq(mine.pot(type(uint256).max), 0, "for good");
    }

    function test_AProofEarnsAThousandthOfThePotOnAQuietDay() public {
        day(0);
        prove(MODEL);
        (uint256 ready, uint256 shares) = mine.earned(ANN);
        eq(ready, 0, "the day is not over");
        eq(shares, 1, "one share");
        vm.expectRevert(AntsMine.NothingToClaim.selector);
        mine.claim(ANN);

        vm.warp(OPEN + 1 days - 1);
        vm.expectRevert(AntsMine.NothingToClaim.selector);
        mine.claim(ANN);
        vm.warp(OPEN + 1 days);
        (ready, shares) = mine.earned(ANN);
        eq(ready, 7_148_726_264, "71.49 ANTS, less 0.01%");
        eq(shares, 0, "no share left open");
        vm.prank(EVE);
        mine.claim(ANN);
        eq(balance(ANN), 7_148_726_264, "paid to Ann, whoever asks");
        eq(HTS.supplyOf(ants), 7_148_726_264, "and nothing else is minted");
        vm.expectRevert(AntsMine.NothingToClaim.selector);
        mine.claim(ANN);
    }

    function test_ABusyDayIsSharedEqually() public {
        HTS.associate(ants, EVE);
        day(3);
        for (uint256 i; i < 1_000; i++) {
            prove(MODEL);
        }
        eq(mine.reward(3), mine.pot(3) / 1_000, "a full day");
        for (uint256 i; i < 200; i++) {
            prove(MODEL2);
        }
        for (uint256 i; i < 50; i++) {
            prove("eve");
        }
        day(4);
        mine.claim(ANN);
        mine.claim(BOB);
        mine.claim(EVE);
        uint256 each = mine.pot(3) / 1_250;
        eq(balance(ANN), net(each * 1_000), "Ann");
        eq(balance(BOB), net(each * 200), "Bob");
        eq(balance(EVE), net(each * 50), "Eve");
        HTS.associate(ants, WALLET);
        mine.claim(WALLET);
        require(
            HTS.supplyOf(ants) <= mine.pot(3) && HTS.supplyOf(ants) + 1_250 > mine.pot(3), "the whole pot"
        );
    }

    function test_EachDayPaysByItsOwnPot() public {
        day(90);
        prove(MODEL);
        prove(MODEL);
        day(91);
        prove(MODEL);
        day(400);
        prove(MODEL);
        mine.claim(ANN);
        uint256 first = net(2 * (mine.pot(90) / 1_000) + mine.pot(91) / 1_000);
        eq(balance(ANN), first, "day 400 is still open");
        day(401);
        mine.claim(ANN);
        eq(balance(ANN), first + net(mine.pot(400) / 1_000), "and paid when it is over");
    }

    /// Random days, miners and claims, against a second way of counting: all proofs in a list.
    function testFuzz_NobodyGetsMoreOrLess(uint256 seed) public {
        uint256[2][] memory log = new uint256[2][](60); // day, miner
        uint256 d;
        uint256 n;
        for (uint256 i; i < 60; i++) {
            seed = uint256(keccak256(abi.encode(seed)));
            d += (seed & 3 == 0) ? (seed >> 8) % 120 : 0;
            day(d);
            uint256 who = (seed >> 64) % 2;
            if ((seed >> 128) % 4 == 0) {
                try mine.claim(who == 0 ? ANN : BOB) {} catch {}
            } else {
                prove(who == 0 ? MODEL : MODEL2);
                log[n++] = [d, who];
            }
        }
        day(d + 1);
        uint256[2] memory owedTo;
        for (uint256 i; i < n; i++) {
            owedTo[log[i][1]] += mine.pot(log[i][0]) / 1_000;
        }
        (uint256 ready,) = mine.earned(ANN);
        uint256 before = balance(ANN);
        try mine.claim(ANN) {} catch {}
        try mine.claim(BOB) {} catch {}
        eq(balance(ANN), before + ready, "earned says what a claim will pay");
        HTS.associate(ants, WALLET);
        (ready,) = mine.earned(WALLET);
        eq(ready, owedTo[0] + owedTo[1] - balance(ANN) - balance(BOB), "the wallet gets the rest");
        // Each claim rounds in favour of the miner.
        require(balance(ANN) >= net(owedTo[0]) && balance(ANN) < net(owedTo[0]) + 61, "Ann");
        require(balance(BOB) >= net(owedTo[1]) && balance(BOB) < net(owedTo[1]) + 61, "Bob");
        try mine.claim(WALLET) {} catch {}
        eq(balance(WALLET), ready, "the wallet");
        eq(HTS.supplyOf(ants), owedTo[0] + owedTo[1], "supply");
        eq(balance(address(mine)), 0, "the mine holds nothing");
    }

    function test_OneInTenThousandGoesToTheWallet() public {
        day(0);
        prove(MODEL);
        day(1);
        (uint256 ready,) = mine.earned(WALLET);
        eq(ready, 0, "nothing before a claim");
        vm.expectEmit(true, true, true, true, address(mine));
        emit AntsMine.Claimed(ANN, 7_148_726_264, 714_944);
        mine.claim(ANN); // the wallet cannot receive the token yet, and nobody else notices
        (ready,) = mine.earned(WALLET);
        eq(ready, 714_944, "the wallet's part");
        vm.expectRevert(abi.encodeWithSelector(AntsMine.TokenService.selector, int64(184)));
        mine.claim(WALLET);
        eq(HTS.supplyOf(ants), 7_148_726_264, "the failed claim minted nothing");

        prove(MODEL);
        day(700);
        mine.claim(ANN);
        HTS.associate(ants, WALLET);
        vm.prank(EVE);
        mine.claim(WALLET);
        eq(balance(WALLET), 2 * 714_944, "nothing is lost, and anybody may ask for it");
        eq(balance(ANN) + balance(WALLET), 2 * 7_149_441_208, "out of the reward, and not on top");
        vm.expectRevert(AntsMine.NothingToClaim.selector);
        mine.claim(WALLET);
    }

    function test_TheWalletTakesNothingFromItself() public {
        HTS.associate(ants, WALLET);
        day(0);
        prove(MODEL);
        mine.mine{value: due}("own", PROGRAM, "a", OUT, good("own", "a"), WALLET);
        day(1);
        mine.claim(ANN);
        mine.mine{value: due}("own", PROGRAM, "b", OUT, good("own", "b"), WALLET);
        (uint256 ready, uint256 shares) = mine.earned(WALLET);
        eq(ready, 7_149_441_208 + 714_944, "its own proof in full, and its part of Ann's");
        eq(shares, 1, "and the proof of today waits");
        mine.claim(WALLET);
        eq(balance(WALLET), 7_149_441_208 + 714_944, "paid");
        day(2);
        (ready,) = mine.earned(WALLET);
        eq(ready, 7_149_441_208, "a credit does not disturb the running day");
        mine.claim(WALLET);
        eq(balance(WALLET), 2 * 7_149_441_208 + 714_944, "and that is paid too");
    }

    function test_WhenThePotsAreTooSmallToShareNobodyPaysForNothing() public {
        day(3_002);
        prove(MODEL);
        day(3_003);
        uint256 before = balance(ANN);
        mine.claim(ANN);
        eq(balance(ANN) - before, mine.pot(3_002) / 1_000, "the last day pays, and is too small for a cut");
        require(balance(ANN) > before, "something");
        vm.expectRevert(AntsMine.NothingLeft.selector);
        mine.mine{value: due}(MODEL, PROGRAM, "i", OUT, good(MODEL, "i"), ANN);
    }

    // ------------------------------------------------------------------------------------------- who is paid

    function test_TheFirstProofDecidesWhomAModelPays() public {
        day(0);
        require(mine.payoutOf(MODEL) == address(0), "nobody yet");
        vm.expectRevert(
            abi.encodeWithSelector(AntsMine.ProofRefused.selector, HashProve.Status.WrongCommitment)
        );
        mine.mine{value: due}(MODEL, PROGRAM, "i", OUT, good(MODEL2, "i"), EVE);
        require(mine.payoutOf(MODEL) == address(0), "a proof that fails decides nothing");

        prove(MODEL);
        require(mine.payoutOf(MODEL) == ANN, "Ann");
        vm.prank(EVE);
        vm.expectRevert(abi.encodeWithSelector(AntsMine.PaysAnother.selector, ANN));
        mine.mine{value: due}(MODEL, PROGRAM, "i", OUT, good(MODEL, "i"), EVE);

        AntHill hill = mine.hillOf(MODEL);
        vm.prank(EVE);
        prove(MODEL); // Eve may send it, for Ann
        (, uint256 shares) = mine.earned(ANN);
        eq(shares, 2, "Ann earns both");
        (, shares) = mine.earned(EVE);
        eq(shares, 0, "Eve nothing");
        require(mine.hillOf(MODEL) == hill, "the hill stays");
    }

    function test_AProofCountsOnceWhoeverSendsIt() public {
        day(0);
        bytes32 input = prove(MODEL);
        bytes memory again = good(MODEL, input);
        require(mine.hillOf(MODEL).counted(input), "counted");
        vm.expectRevert(AntsMine.AlreadyMined.selector);
        mine.mine{value: due}(MODEL, PROGRAM, input, OUT, again, ANN);
        vm.prank(EVE);
        vm.expectRevert(AntsMine.AlreadyMined.selector);
        mine.mine{value: due}(MODEL, PROGRAM, input, OUT, again, ANN);
        vm.prank(EVE);
        vm.expectRevert(
            abi.encodeWithSelector(AntsMine.ProofRefused.selector, HashProve.Status.WrongCommitment)
        );
        mine.mine{value: due}("eve", PROGRAM, input, OUT, again, EVE); // under a model of her own
        day(1);
        vm.expectRevert(AntsMine.AlreadyMined.selector);
        mine.mine{value: due}(MODEL, PROGRAM, input, OUT, again, ANN);
        eq(mine.proofsOn(0), 1, "one");
        eq(mine.proofsOn(1), 0, "none");
    }

    function test_OnlyTheMineWritesInAHill() public {
        day(0);
        prove(MODEL);
        AntHill hill = mine.hillOf(MODEL);
        vm.prank(ANN);
        vm.expectRevert(AntHill.NotTheMine.selector);
        hill.count("a proof that Eve wants to spoil");
        vm.prank(EVE);
        vm.expectRevert(AntHill.NotTheMine.selector);
        hill.pay(EVE, PROGRAM);
    }

    function test_AModelCanBeOpenedBeforeTheStartAndForFree() public {
        vm.warp(OPEN - 7 days);
        AntHill hill = mine.open(MODEL, PROGRAM, "i", OUT, good(MODEL, "i"), ANN);
        require(mine.hillOf(MODEL) == hill && mine.payoutOf(MODEL) == ANN, "the model pays Ann");
        require(!hill.counted("i"), "the proof has not counted");
        vm.expectRevert(abi.encodeWithSelector(AntsMine.PaysAnother.selector, ANN));
        mine.open(MODEL, PROGRAM, "i", OUT, good(MODEL, "i"), EVE);
        day(0);
        (, uint256 shares) = mine.earned(ANN);
        eq(shares, 0, "nothing earned");
        mine.mine{value: due}(MODEL, PROGRAM, "i", OUT, good(MODEL, "i"), ANN);
        (, shares) = mine.earned(ANN);
        eq(shares, 1, "the same proof can still be mined");
        require(mine.hillOf(MODEL) == hill, "in the same hill");
        mine.open(MODEL, PROGRAM, "i", OUT, good(MODEL, "i"), ANN);
        (, shares) = mine.earned(ANN);
        eq(shares, 1, "opening it again changes nothing");
    }

    function test_OpeningNeedsTheSameProofAsMining() public {
        vm.expectRevert(
            abi.encodeWithSelector(AntsMine.ProofRefused.selector, HashProve.Status.WrongCommitment)
        );
        mine.open(MODEL, PROGRAM, "i", OUT, good(MODEL2, "i"), EVE);
        vm.expectRevert(
            abi.encodeWithSelector(AntsMine.ProofRefused.selector, HashProve.Status.VerdictNotAccepted)
        );
        mine.open(MODEL, PROGRAM, "i", OUT, bundle(MODEL, 2, 0, "i", OUT), EVE); // only FlashProve 2 may say that
        vm.expectRevert(AntsMine.NotAVersion.selector);
        mine.open(MODEL, "another program", "i", OUT, good(MODEL, "i"), EVE);
        bytes32 example = 0x79a5a2bc7a469b40df73dedf40abeb740671e8ae8077738bd3743897aeb22183;
        vm.expectRevert(AntsMine.PublicExample.selector);
        mine.open(example, PROGRAM, "i", OUT, good(example, "i"), EVE);
        require(address(mine.hillOf(MODEL)) == address(0) && mine.payoutOf(MODEL) == address(0), "nothing decided");
    }

    /// Eve can make false proofs for PROGRAM. She takes Ann's and Bob's models with them, before those two come.
    function test_ABrokenVersionKeepsNoModel() public {
        AntsVote vote = mine.vote();
        day(0);
        mine.mine{value: due}(MODEL, PROGRAM, "false", OUT, good(MODEL, "false"), EVE);
        vm.expectRevert(abi.encodeWithSelector(AntsMine.PaysAnother.selector, EVE));
        mine.open(MODEL, PROGRAM2, "i", OUT, good(MODEL, "i"), ANN);
        vm.prank(TEAM);
        vote.drop(PROGRAM);
        require(mine.payoutOf(MODEL) == address(0), "the next proof decides");
        vm.expectRevert(AntsMine.NotAVersion.selector);
        mine.mine{value: due}(MODEL, PROGRAM, "j", OUT, good(MODEL, "j"), EVE);
        mine.mine{value: due}(MODEL, PROGRAM2, "i", OUT, good(MODEL, "i"), ANN);
        require(mine.payoutOf(MODEL) == ANN, "Ann has her model back");
        vm.expectRevert(abi.encodeWithSelector(AntsMine.PaysAnother.selector, ANN));
        mine.open(MODEL, PROGRAM2, "j", OUT, good(MODEL, "j"), EVE);
        vm.expectRevert(AntsMine.AlreadyMined.selector);
        mine.mine{value: due}(MODEL, PROGRAM2, "false", OUT, good(MODEL, "false"), ANN); // what has counted stays so
        (, uint256 shares) = mine.earned(EVE);
        eq(shares, 1, "and what it earned stays, too");
    }

    function test_AModelStaysWhileOneOfItsVersionsIsOnTheList() public {
        AntsVote vote = mine.vote();
        mine.open(MODEL, PROGRAM, "i", OUT, good(MODEL, "i"), ANN);
        mine.open(MODEL, PROGRAM2, "i", OUT, good(MODEL, "i"), ANN);
        mine.open(MODEL2, PROGRAM, "i", OUT, good(MODEL2, "i"), BOB);
        vm.prank(TEAM);
        vote.drop(PROGRAM);
        require(mine.payoutOf(MODEL) == ANN, "Ann has shown a newer proof in time");
        vm.expectRevert(abi.encodeWithSelector(AntsMine.PaysAnother.selector, ANN));
        mine.open(MODEL, PROGRAM2, "j", OUT, good(MODEL, "j"), EVE);
        require(mine.payoutOf(MODEL2) == address(0), "Bob has not");
        mine.open(MODEL2, PROGRAM2, "j", OUT, good(MODEL2, "j"), BOB);
        require(mine.payoutOf(MODEL2) == BOB, "but he can do it afterwards");
    }

    function test_AModelStaysWhicheverVersionItWasProvenWith() public {
        mine.open(MODEL, PROGRAM2, "i", OUT, good(MODEL, "i"), ANN);
        vm.expectRevert(abi.encodeWithSelector(AntsMine.PaysAnother.selector, ANN));
        mine.open(MODEL, PROGRAM, "i", OUT, good(MODEL, "i"), EVE);
        require(mine.payoutOf(MODEL) == ANN, "Ann");
    }

    /// Hedera lets a contract keep 16,384,000 words. Neither the mine nor HashProve may need a new one for a proof.
    function test_AProofTakesSpaceOnlyInItsModelsOwnHill() public {
        day(0);
        prove(MODEL);
        AntHill hill = mine.hillOf(MODEL);
        vm.record();
        bytes32 input = prove(MODEL);
        (, bytes32[] memory writes) = vm.accesses(address(mine));
        eq(writes.length, 2, "the miner's word and the day's, which exist");
        (, writes) = vm.accesses(address(hp));
        eq(writes.length, 0, "nothing in HashProve");
        (, writes) = vm.accesses(address(hill));
        eq(writes.length, 3, "three in the hill");
        require(writes[0] == 0 && writes[1] == keccak256(abi.encode(PROGRAM, uint256(1))), "two that exist");
        require(writes[2] == keccak256(abi.encode(input, uint256(2))), "and a new one for this proof");
        require(vm.load(address(hill), 0) == bytes32(uint256(uint160(ANN))), "as before");
    }

    function test_ASettlementElsewhereDoesNotUseAProofUp() public {
        day(0);
        bytes32 input = keccak256("shared");
        vm.prank(EVE);
        bytes32 id = hp.register(MODEL, PROGRAM, 0, 2, "");
        vm.prank(EVE);
        (bool valid,) = hp.verify(input, id, input, OUT, good(MODEL, input));
        require(valid, "Eve settles it for herself");
        vm.prank(EVE);
        hp.revoke(id, "and withdraws the model that she registered");
        mine.mine{value: due}(MODEL, PROGRAM, input, OUT, good(MODEL, input), ANN);
        eq(mine.proofsOn(0), 1, "Ann can still mine it");
    }

    function test_AnAddressThatCanNeverBePaidIsRefused() public {
        day(0);
        address[2] memory gone = [address(0x765432), address(0x999999)];
        for (uint256 i; i < 2; i++) {
            HTS.forget(gone[i]);
            vm.expectRevert(AntsMine.BadPayout.selector);
            mine.mine{value: due}("new", PROGRAM, "i", OUT, good("new", "i"), gone[i]);
        }
        vm.expectRevert(AntsMine.BadPayout.selector);
        mine.mine{value: due}("new", PROGRAM, "i", OUT, good("new", "i"), address(0));
        vm.expectRevert(AntsMine.BadPayout.selector); // the token service pays nobody from and to the same account
        mine.mine{value: due}("new", PROGRAM, "i", OUT, good("new", "i"), address(mine));
        // The token service makes an account for any other address when it is paid, so that one need not exist yet.
        address fresh = address(uint160(uint256(keccak256("a new wallet"))));
        HTS.forget(fresh);
        mine.mine{value: due}("new", PROGRAM, "i", OUT, good("new", "i"), fresh);
        require(mine.payoutOf("new") == fresh, "a new wallet");
    }

    function test_ThePublicExamplesCannotMine() public {
        day(0);
        bytes32[4] memory barred;
        barred[0] = 0x7a285919b43961861d9839530c26725accf26aa6d74e3c2afa31b9dc6bcd18fe;
        barred[1] = 0x79a5a2bc7a469b40df73dedf40abeb740671e8ae8077738bd3743897aeb22183;
        barred[2] = vm.parseJsonBytes32(vm.readFile("fixtures/full-size/summary.json"), ".commitment_id");
        barred[3] = vm.parseJsonBytes32(vm.readFile("fixtures/small/summary.json"), ".commitment_id");
        for (uint256 i; i < 4; i++) {
            vm.expectRevert(AntsMine.PublicExample.selector);
            mine.mine{value: due}(barred[i], PROGRAM, "i", OUT, good(barred[i], "i"), EVE);
        }
    }

    function test_NothingIsLostWhileAnAddressCannotReceive() public {
        day(0);
        prove("eve");
        day(1);
        vm.expectRevert(abi.encodeWithSelector(AntsMine.TokenService.selector, int64(184)));
        mine.claim(EVE);
        eq(HTS.supplyOf(ants), 0, "the failed claim minted nothing");
        day(500);
        HTS.associate(ants, EVE);
        mine.claim(EVE);
        eq(balance(EVE), net(mine.pot(0) / 1_000), "paid in full, much later");
    }

    function test_NothingIsLostWhileTheNetworkIsBusy() public {
        day(0);
        prove(MODEL);
        prove(MODEL2);
        HTS.associate(ants, BOB);
        day(1);
        mine.claim(BOB);
        int64 all = int64(uint64(balance(BOB)));
        vm.prank(BOB);
        HTS.transferToken(ants, BOB, address(mine), all); // somebody sends ants to the mine
        HTS.setBusy(true);
        vm.expectRevert(abi.encodeWithSelector(AntsMine.TokenService.selector, int64(366)));
        mine.claim(ANN);
        HTS.setBusy(false);
        mine.claim(ANN);
        eq(balance(ANN), net(mine.pot(0) / 1_000), "paid in full");
        eq(balance(address(mine)), net(mine.pot(0) / 1_000), "with new ants, and not with those that came back");
    }

    // ------------------------------------------------------------------------------------------- the commission

    function test_AProofCostsATenthOfACentAndATypingErrorLittleMore() public {
        eq(due, 2_122_241, "a tenth of a cent in tinybars");
        day(0);
        uint256[4] memory wrong = [uint256(0), due - 1, 2 * due + 1, 1 ether];
        for (uint256 i; i < 4; i++) {
            vm.expectRevert(abi.encodeWithSelector(AntsMine.WrongCommission.selector, due));
            mine.mine{value: wrong[i]}(MODEL, PROGRAM, "i", OUT, good(MODEL, "i"), ANN);
        }
        eq(mine.proofsOn(0), 0, "a refusal does not use the proof up");
        mine.mine{value: due}(MODEL, PROGRAM, "i", OUT, good(MODEL, "i"), ANN);
        mine.mine{value: 2 * due}(MODEL, PROGRAM, "j", OUT, good(MODEL, "j"), ANN);
        eq(mine.proofsOn(0), 2, "both count");
        eq(address(mine).balance, 3 * due, "and the mine keeps what it got for now");

        vm.store(address(0x168), 0, bytes32(uint256(1_413_600))); // HBAR is worth ten times as much
        eq(mine.commission(), due / 10, "the commission follows the rate");
    }

    function test_AnybodyCanSendTheCommissionsToTheWalletAndNowhereElse() public {
        day(0);
        for (uint256 i; i < 235; i++) {
            prove(MODEL);
        }
        require(address(mine).balance <= 5e8, "not yet 5 HBAR");
        vm.expectRevert(AntsMine.NothingToPay.selector);
        mine.payCommission();
        prove(MODEL);
        prove(MODEL2);
        vm.prank(EVE);
        mine.payCommission();
        eq(WALLET.balance, 1 + 237 * due - 5e8, "all but 5 HBAR");
        eq(address(mine).balance, 5e8, "which stay for rent");
        eq(EVE.balance, 1 ether, "nobody else gets any");
        vm.expectRevert(AntsMine.NothingToPay.selector);
        mine.payCommission();
        prove(MODEL);
        day(1);
        mine.claim(ANN);
        eq(WALLET.balance, 1 + 237 * due - 5e8, "a claim does not touch the commissions");
        mine.payCommission();
        eq(WALLET.balance, 1 + 238 * due - 5e8, "the next one");
        eq(address(mine).balance, 5e8, "the rest does not shrink");
    }

    function test_AWalletThatRefusesHarmsOnlyItself() public {
        MoodyWallet moody = new MoodyWallet();
        AntsMine other = new AntsMine{value: 20e8}(hp, both(), TEAM, OPEN, address(moody), "");
        HTS.associate(other.token(), ANN);
        vm.deal(address(other), 6e8);
        for (uint256 mood = 1; mood < 4; mood++) {
            moody.set(mood);
            day(mood);
            bytes32 input = bytes32(mood);
            other.mine{value: due}(MODEL, PROGRAM, input, OUT, good(MODEL, input), ANN);
            vm.expectRevert(AntsMine.PaymentFailed.selector);
            other.payCommission{gas: 1_000_000}();
            day(mood + 1);
            other.claim(ANN);
            eq(HTS.balanceOf(other.token(), ANN), mood * net(other.pot(0) / 1_000), "Ann is paid");
            eq(address(other).balance, 6e8 + mood * due, "the commissions wait");
        }
        moody.set(0);
        other.payCommission();
        eq(address(moody).balance, 1e8 + 3 * due, "and arrive when the wallet takes them");
    }

    function test_WithoutAnExchangeRateMiningIsFreeAndGoesOn() public {
        day(0);
        bytes[3] memory broken = [bytes(hex""), hex"5f5ffd", hex"60205f5ff3"]; // gone, failing, and an answer of zero
        for (uint256 i; i < 3; i++) {
            vm.etch(address(0x168), broken[i]);
            eq(mine.commission(), 0, "no rate, no commission");
            bytes32 input = bytes32(i + 1);
            mine.mine(MODEL, PROGRAM, input, OUT, good(MODEL, input), ANN);
            vm.expectRevert(abi.encodeWithSelector(AntsMine.WrongCommission.selector, 0));
            mine.mine{value: 1}(MODEL, PROGRAM, "x", OUT, good(MODEL, "x"), ANN);
        }
        vm.etch(address(0x168), hex"60015ff3"); // an answer of one byte
        eq(mine.commission(), 0, "nor for an answer that makes no sense");
        vm.etch(address(0x168), hex"fe"); // and one that uses up all the gas it gets
        mine.mine{gas: 1_000_000}(MODEL, PROGRAM, "y", OUT, good(MODEL, "y"), ANN);
        eq(mine.proofsOn(0), 4, "they all count");
    }

    // ------------------------------------------------------------------------------------------- what counts

    function test_EachVersionHasItsOwnVerdictsThatCount() public {
        day(0);
        for (uint8 verdict; verdict < 8; verdict++) {
            bytes memory b = bundle(MODEL, verdict, 0, "i", OUT);
            if (verdict != 1 && verdict != 2) {
                vm.expectRevert(
                    abi.encodeWithSelector(
                        AntsMine.ProofRefused.selector, HashProve.Status.VerdictNotAccepted
                    )
                );
                mine.mine{value: due}(MODEL, PROGRAM2, "i", OUT, b, ANN);
            }
        }
        mine.mine{value: due}(MODEL, PROGRAM2, "i", OUT, bundle(MODEL, 2, 0, "i", OUT), ANN);
        eq(mine.proofsOn(0), 1, "WITHIN LIMITS counts for FlashProve 2, and not for 0.16, see below");
        mine.mine{value: due}(MODEL, PROGRAM2, "j", OUT, bundle(MODEL, 1, 0, "j", OUT), ANN);
        (, uint256 shares) = mine.earned(ANN);
        eq(shares, 2, "a YES earns the same");
        vm.expectRevert(AntsMine.NotAVersion.selector);
        mine.mine{value: due}(MODEL, "another program", "k", OUT, good(MODEL, "k"), ANN);
        vm.expectRevert(AntsMine.AlreadyMined.selector);
        mine.mine{value: due}(MODEL, PROGRAM, "i", OUT, good(MODEL, "i"), ANN); // one proof, two programs
    }

    function test_OnlyAPlainYesCounts() public {
        day(0);
        for (uint8 verdict; verdict < 8; verdict++) {
            if (verdict != 1) {
                refused(HashProve.Status.VerdictNotAccepted, bundle(MODEL, verdict, 0, "i", OUT));
            }
        }
        refused(HashProve.Status.CallFailed, bundle(MODEL, 1, 1, "i", OUT));
        refused(HashProve.Status.WrongCommitment, bundle(MODEL2, 1, 0, "i", OUT));
        refused(HashProve.Status.DigestMismatch, bundle(MODEL, 1, 0, "another input", OUT));
        refused(HashProve.Status.DigestMismatch, bundle(MODEL, 1, 0, "i", "another output"));
        refused(HashProve.Status.MalformedBundle, "");
        eq(mine.proofsOn(0), 0, "no share");
        mine.mine{value: due}(MODEL, PROGRAM, "i", OUT, good(MODEL, "i"), ANN);
        eq(mine.proofsOn(0), 1, "a refusal does not use the proof up");
    }

    function refused(HashProve.Status why, bytes memory proof) private {
        vm.expectRevert(abi.encodeWithSelector(AntsMine.ProofRefused.selector, why));
        mine.mine{value: due}(MODEL, PROGRAM, "i", OUT, proof, ANN);
    }

    function test_ARealProofCountsForItsOwnProgramOnly() public {
        bytes memory code = vm.parseJsonBytes(vm.readFile("artifacts/SP1Verifier.json"), ".bytecode");
        address sp1;
        assembly {
            sp1 := create(0, add(code, 0x20), mload(code))
        }
        HashProve real = new HashProve(new FlashProveZKVerifier(sp1));
        string memory j = vm.readFile("fixtures/small-1.1.1/summary.json");
        bytes memory b = vm.readFileBinary("fixtures/small-1.1.1/bundle.bin");
        bytes32 commitment = vm.parseJsonBytes32(j, ".commitment_id");
        bytes32 input = vm.parseJsonBytes32(j, ".input_digest");
        bytes32 output = vm.parseJsonBytes32(j, ".output_hash");
        bytes32 vkey = vm.parseJsonBytes32(j, ".vkey");
        for (uint256 i; i < 2; i++) {
            AntsVote.Version[] memory v = both();
            v[1].program = vkey;
            AntsMine m = new AntsMine{value: 20e8}(real, v, TEAM, OPEN, WALLET, "");
            // The example's commitment is barred, so the test gives it a hill behind the contract's back.
            vm.prank(address(m));
            AntHill hill = new AntHill();
            vm.store(
                address(m),
                keccak256(abi.encode(commitment, uint256(0))),
                bytes32(uint256(uint160(address(hill))))
            );
            require(m.hillOf(commitment) == hill, "the storage slot");
            day(0);
            if (i == 1) {
                vm.expectRevert(
                    abi.encodeWithSelector(AntsMine.ProofRefused.selector, HashProve.Status.ProofRejected)
                );
            }
            m.mine{value: due}(commitment, i == 0 ? vkey : PROGRAM, input, output, b, ANN);
            eq(m.proofsOn(0), 1 - i, "counted for its own program only");
            vm.warp(NOON);
        }
    }

    // ------------------------------------------------------------------------------------------- the start

    function test_NobodyMinesBeforeTheStart() public {
        vm.warp(OPEN - 1);
        vm.expectRevert(AntsMine.NotOpen.selector);
        mine.mine{value: due}(MODEL, PROGRAM, "i", OUT, good(MODEL, "i"), ANN);
        vm.expectRevert(AntsMine.NotOpen.selector);
        mine.claim(ANN);
        vm.expectRevert(AntsMine.NotOpen.selector);
        mine.today();
        vm.warp(OPEN);
        eq(mine.today(), 0, "day 0");
        prove(MODEL);
        vm.warp(OPEN + 1 days - 1);
        eq(mine.today(), 0, "still day 0");
        vm.warp(OPEN + 1 days);
        eq(mine.today(), 1, "day 1");
    }

    function test_OnMainnetTheRulesArePublicAWeekBefore() public {
        uint256 midnight = NOON - 12 hours;
        badSetup(hp, TEAM, midnight + 7 days, WALLET); // half a day short
        new AntsMine{value: 20e8}(hp, both(), TEAM, midnight + 8 days, WALLET, "");
        badSetup(hp, TEAM, midnight + 8 days + 1, WALLET); // not midnight
        badSetup(hp, TEAM, midnight + 91 days, WALLET); // milliseconds, or a typing error
        badSetup(HashProve(address(0xdead)), TEAM, OPEN, WALLET);
        badSetup(hp, TEAM, OPEN, address(0x5E1F)); // no such account, or an empty one
        badSetup(hp, address(0x5E1F), OPEN, WALLET); // the same for who proposes versions
        vm.expectRevert(AntsVote.BadVersion.selector);
        new AntsMine{value: 20e8}(hp, new AntsVote.Version[](0), TEAM, OPEN, WALLET, ""); // nothing would count
        vm.chainId(296);
        new AntsMine{value: 20e8}(hp, both(), TEAM, midnight, WALLET, ""); // a test network can start at once
    }

    function test_AMineWithoutAProposerKeepsItsListForGood() public {
        AntsVote vote = new AntsMine{value: 20e8}(hp, both(), address(0), OPEN, WALLET, "").vote();
        require(vote.proposer() == address(0), "somebody can propose");
        bytes32 listed = both()[0].program;
        vm.expectRevert(AntsVote.NotTheProposer.selector);
        vm.prank(TEAM);
        vote.propose(keccak256("a new program"), 2, "");
        vm.expectRevert(AntsVote.NotTheProposer.selector);
        vm.prank(TEAM);
        vote.drop(listed);
    }

    function badSetup(HashProve hashProve, address proposer, uint256 opensAt, address wallet) private {
        vm.expectRevert(AntsMine.BadSetup.selector);
        new AntsMine{value: 20e8}(hashProve, both(), proposer, opensAt, wallet, "");
    }
}
