// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.28;

import {AntsVote, IAnts} from "./AntsVote.sol";
import {HashProve} from "./HashProve.sol";
import {IHederaTokenService} from "./IHederaTokenService.sol";

/// @title AntsMine: $ANTS, the reward for proofs that pass HashProve
/// @notice An $ANTS token comes into existence in one way: somebody mines a proof here. Nothing is minted in
///         advance, for anybody. This contract has no owner and holds the token's only key, so nobody can mint
///         besides, or change a rule of this page.
///
///         WHAT COUNTS. A proof that Anthropic's FlashProve verifier accepts, shown by one of the checking programs
///         that `vote` lists. That list is the only thing that can change: $ANTS holders vote on new versions of
///         FlashProve, and the project alone can take a broken one off. FlashProve 2 proves a batch of replies at
///         once. Such a proof earns the same as one about a single reply.
///
///         THE SCHEDULE. Half of the maximum supply is on offer in the first quarter (13 weeks), a quarter of
///         it in the second, and so on. Every day of a quarter has the same pot. The proofs of a day share it
///         equally, and none earns more than a thousandth of it. What a day does not pay out is never minted.
///
///         WHO IS PAID. Not who sends a proof, because anybody can copy one. The first proof of a model names an
///         address, and all proofs of that model pay it. So `open` your model before you show a proof of it to
///         anybody. A call that fails shows its proof to everybody, too. If all versions that the address has proven
///         the model with are taken off the list, the next proof decides again. So nobody keeps what they took with
///         false proofs of a broken version. For FlashProve 2, a model is its weights and the plan they run with.
///
///         WHAT IT COSTS. A tenth of a US cent for each mined proof, in HBAR, and 0.01% of the $ANTS that it earns.
///         Both go to the project's `wallet`, and nobody can raise them or send them elsewhere. Claiming costs only
///         the network's own fees.
///
///         WHAT THIS CONTRACT CANNOT KNOW. Whether somebody needed the reply, or how large the model is. A proof
///         about a useless prompt earns the same as any other, and costs the same hours of computing.
///
///         PRIVACY. Mining is public for good, like every settlement with HashProve. With FlashProve 0.16, it gives
///         away the length of prompt and reply.
contract AntsMine {
    struct Miner {
        uint32 day; // the last day with a proof
        uint32 shares; // proofs on that day, not yet turned into tokens
        uint64 owed; // from the days before, and for the `wallet` its part of what others claim
    }

    event Opened(bytes32 indexed commitmentId, address indexed payout, AntHill hill);
    event Mined(
        uint256 indexed day,
        address indexed payout,
        bytes32 indexed commitmentId,
        bytes32 program,
        bytes32 inputHash
    );
    /// @param cut What the `wallet` is credited with, besides.
    event Claimed(address indexed payout, uint256 amount, uint256 cut);
    event CommissionPaid(uint256 tinybars);

    error BadSetup();
    error RefundFailed();
    error NotOpen();
    error WrongCommission(uint256 tinybars);
    /// @dev This program isn't on the list, or not yet.
    error NotAVersion();
    error PublicExample();
    error BadPayout();
    /// @dev This model's proofs pay another address.
    error PaysAnother(address payout);
    error ProofRefused(HashProve.Status reason);
    error AlreadyMined();
    error NothingToClaim();
    /// @dev More than eight years after the start, a day's pot is too small to share.
    error NothingLeft();
    error NothingToPay();
    error PaymentFailed();
    error TokenService(int64 responseCode);

    uint256 public constant DECIMALS = 8;
    uint256 public constant MAX_SUPPLY = 13_011_983 * 10 ** DECIMALS;
    /// @notice Days until the pot halves.
    uint256 public constant QUARTER = 91;
    /// @notice So many proofs earn a whole pot. Fewer leave a part of it unminted.
    uint256 public constant FULL_DAY = 1_000;
    /// @notice One in so many of the $ANTS that proofs earn goes to the `wallet`: 0.01%.
    uint256 public constant CUT = 10_000;

    uint256 private constant MAINNET = 295;
    /// @dev The commitments of FlashProve 0.16.0's two public examples. Everybody has their proofs. FlashProve 2 has
    ///      only a toy, and its checking program calls it one.
    bytes32 private constant EXAMPLE_FULL =
        0x7a285919b43961861d9839530c26725accf26aa6d74e3c2afa31b9dc6bcd18fe;
    bytes32 private constant EXAMPLE_SMALL =
        0x79a5a2bc7a469b40df73dedf40abeb740671e8ae8077738bd3743897aeb22183;

    uint256 private constant COMMISSION = 10_000_000; // a tenth of a US cent, in tinycents
    /// @dev 5 HBAR of the commissions stay here for the rent of contract and token, should Hedera ever charge it.
    ///      Then the votes' contract and the hills need some as well. Anybody can send it to them.
    uint256 private constant RESERVE = 5 * 10 ** 8;
    address private constant RATES = address(0x168); // Hedera's exchange rate contract (HIP-475)
    IHederaTokenService private constant HTS = IHederaTokenService(address(0x167));
    int64 private constant SUCCESS = 22;

    HashProve public immutable hashProve;
    /// @notice When the first day starts.
    uint256 public immutable opensAt;
    /// @notice Where the commission and the cut go.
    address public immutable wallet;
    address public immutable token;
    /// @notice Which checking programs count, and the votes about new ones.
    AntsVote public immutable vote;

    mapping(bytes32 commitmentId => AntHill) public hillOf;
    mapping(uint256 day => uint256) public proofsOn;
    mapping(address payout => Miner) private _miners;

    /// @notice Creates the token too. Send its creation fee along: what is left of it comes back.
    /// @param versions The checking programs that count from the start.
    /// @param proposer Who can propose further ones to $ANTS holders, and drop a broken one. 0 for nobody, ever.
    /// @param wallet_ An account with some HBAR in it, by the address that a mirror node calls its `evm_address`.
    ///                The same goes for `proposer`.
    /// @param memo Where the token's picture and description are. The token carries it.
    constructor(
        HashProve hashProve_,
        AntsVote.Version[] memory versions,
        address proposer,
        uint256 opensAt_,
        address wallet_,
        string memory memo
    ) payable {
        // On mainnet, the rules are public a week before the first day.
        uint256 notice = block.chainid == MAINNET ? 7 days : 0;
        if (
            address(hashProve_).code.length == 0 || opensAt_ % 1 days != 0
                || opensAt_ > block.timestamp + 90 days
                || (notice != 0 && opensAt_ < block.timestamp + notice)
                // No code hash: there is no such account, or it is empty, or this is not how Hedera spells it.
                || wallet_.codehash == 0 || (proposer != address(0) && proposer.codehash == 0)
        ) revert BadSetup();
        hashProve = hashProve_;
        opensAt = opensAt_;
        wallet = wallet_;

        IHederaTokenService.HederaToken memory t;
        t.name = "HashProve Ants";
        t.symbol = "ANTS";
        t.memo = memo;
        t.treasury = address(this);
        t.tokenSupplyType = true; // finite
        t.maxSupply = int64(uint64(MAX_SUPPLY));
        t.tokenKeys = new IHederaTokenService.TokenKey[](1);
        t.tokenKeys[0].keyType = 16; // supply. No other key exists, so nobody can freeze, wipe, pause or edit.
        t.tokenKeys[0].key.contractId = address(this);
        t.expiry.autoRenewAccount = address(this);
        t.expiry.autoRenewPeriod = 90 days;
        (int64 code, address created) =
            HTS.createFungibleToken{value: msg.value}(t, 0, int32(uint32(DECIMALS)));
        _done(code);
        token = created;
        vote = new AntsVote(IAnts(created), proposer, versions);
        (bool sent,) = msg.sender.call{value: address(this).balance}("");
        if (!sent) revert RefundFailed();
    }

    // ------------------------------------------------------------------------------------------- mining

    /// @notice Has HashProve check a proof, and earns a share of today's pot with it. Each proof counts once.
    ///         Send the `commission` along, or a little more in case the exchange rate moves on the way. All of it
    ///         is taken, so more than twice as much is refused.
    /// @param program The checking program behind the proof.
    /// @param payout Who is paid. See `open`.
    function mine(
        bytes32 commitmentId,
        bytes32 program,
        bytes32 inputHash,
        bytes32 outputHash,
        bytes calldata proof,
        address payout
    ) external payable {
        uint256 due = commission();
        if (msg.value < due || msg.value > 2 * due) revert WrongCommission(due);
        uint256 day = today();
        if (pot(day) < FULL_DAY) revert NothingLeft();
        AntHill hill = open(commitmentId, program, inputHash, outputHash, proof, payout);
        if (!hill.count(inputHash)) revert AlreadyMined();

        Miner storage m = _closeDay(payout, day);
        m.shares++;
        proofsOn[day]++;
        emit Mined(day, payout, commitmentId, program, inputHash);
    }

    /// @notice Decides with a proof whom a model's proofs pay, and counts nothing: the same proof can still be mined.
    ///         It works before the first day and takes no commission, so neither the clock nor the exchange rate can
    ///         make it fail. To keep a model when an old version is taken off, show a proof with a newer one as well.
    /// @param payout Who is paid. While a version behind another address is on the list, only that one is accepted.
    function open(
        bytes32 commitmentId,
        bytes32 program,
        bytes32 inputHash,
        bytes32 outputHash,
        bytes calldata proof,
        address payout
    ) public returns (AntHill hill) {
        uint16 verdicts = vote.verdictsOf(program);
        if (verdicts == 0) revert NotAVersion();
        if (payout == address(0) || payout == address(this)) revert BadPayout();
        hill = hillOf[commitmentId];
        if (address(hill) == address(0)) {
            if (commitmentId == EXAMPLE_FULL || commitmentId == EXAMPLE_SMALL) revert PublicExample();
            hill = hillOf[commitmentId] = new AntHill();
        }
        address paid = hill.payout();
        if (payout != paid) {
            if (_stands(hill)) revert PaysAnother(paid);
            _mustBeKnown(payout);
            emit Opened(commitmentId, payout, hill);
        }
        HashProve.Status status =
            hashProve.checkProof(commitmentId, program, verdicts, inputHash, outputHash, proof);
        if (status != HashProve.Status.Accepted) revert ProofRefused(status);
        hill.pay(payout, program);
    }

    /// @notice Mints what an address has earned on finished days, less the cut, and sends it there. Anybody may call
    ///         it. The `wallet` is credited with the cut, and gets it by a claim of its own.
    /// @dev Fails, and changes nothing, while the address is not associated with the token. For the wallet, this is no
    ///      more than a number in the books, so nothing about it may stop anybody else.
    function claim(address payout) external {
        Miner storage m = _closeDay(payout, today());
        (uint256 amount, uint256 cut) = _split(payout, m.owed);
        if (amount == 0) revert NothingToClaim();
        m.owed = 0;
        _miners[wallet].owed += uint64(cut);
        emit Claimed(payout, amount, cut);
        vote.settle(); // a vote that is over gets counted before there are more tokens
        (int64 code,,) = HTS.mintToken(token, int64(uint64(amount)), new bytes[](0));
        _done(code);
        _done(HTS.transferToken(token, address(this), payout, int64(uint64(amount))));
    }

    /// @notice Sends the commissions, all but 5 HBAR, to the `wallet`. Anybody may call it.
    /// @dev Not a part of `mine` or `claim`: an account that demands its own signature for what it receives halts
    ///      whoever pays it, and nothing about the wallet may stop anybody else.
    function payCommission() external {
        uint256 hbar = address(this).balance;
        if (hbar <= RESERVE) revert NothingToPay();
        emit CommissionPaid(hbar - RESERVE);
        (bool sent,) = wallet.call{value: hbar - RESERVE}("");
        if (!sent) revert PaymentFailed();
    }

    /// @dev Whether a version on the list stands behind the address that a hill pays.
    function _stands(AntHill hill) private view returns (bool) {
        AntsVote.Version[] memory versions = vote.versions();
        for (uint256 i = 0; i < versions.length; i++) {
            if (hill.provenWith(versions[i].program)) return true;
        }
        return false;
    }

    /// @dev An address of twelve zero bytes and a number is right only for an account that has no other address. Any
    ///      other could never be paid, so this asks the token service whether it knows this one. If not, it answers
    ///      with another code or with a failed call.
    function _mustBeKnown(address payout) private view {
        if (uint160(payout) >> 64 != 0) return;
        (bool known, bytes memory code) =
            address(HTS).staticcall(abi.encodeCall(HTS.isFrozen, (token, payout)));
        if (!known || abi.decode(code, (int64)) != SUCCESS) revert BadPayout();
    }

    /// @dev What an address gets of what it is owed, and what the `wallet` gets. The wallet takes nothing from itself.
    function _split(address payout, uint256 owed) private view returns (uint256 amount, uint256 cut) {
        cut = payout == wallet ? 0 : owed / CUT;
        amount = owed - cut;
    }

    /// @dev Turns the shares of an earlier day into tokens owed. That day is over, so its count is final.
    function _closeDay(address payout, uint256 day) private returns (Miner storage m) {
        m = _miners[payout];
        if (m.day != day) {
            m.owed += uint64(m.shares * reward(m.day));
            m.shares = 0;
            m.day = uint32(day);
        }
    }

    // ------------------------------------------------------------------------------------------- views

    /// @notice Days since the start, from 0.
    function today() public view returns (uint256) {
        uint256 time = _now();
        if (time < opensAt) revert NotOpen();
        return (time - opensAt) / 1 days;
    }

    /// @notice What `mine` asks for a proof: a tenth of a US cent, in tinybars at the network's own exchange rate.
    function commission() public view returns (uint256) {
        (bool known, bytes memory tinybars) =
            RATES.staticcall{gas: 100_000}(abi.encodeWithSignature("tinycentsToTinybars(uint256)", COMMISSION));
        // Without a rate, mining goes on and is free. The limit leaves enough gas for that.
        return known && tinybars.length == 32 ? abi.decode(tinybars, (uint256)) : 0;
    }

    /// @notice The most that can be minted for one day.
    function pot(uint256 day) public pure returns (uint256) {
        return (MAX_SUPPLY >> (day / QUARTER + 1)) / QUARTER;
    }

    /// @notice What each proof of a day earns, before the cut. It can still fall while the day runs.
    function reward(uint256 day) public view returns (uint256) {
        uint256 proofs = proofsOn[day];
        return pot(day) / (proofs > FULL_DAY ? proofs : FULL_DAY);
    }

    /// @return ready What a claim pays now, after the cut.
    /// @return shares The address's proofs on the day that is still running.
    function earned(address payout) external view returns (uint256 ready, uint256 shares) {
        Miner memory m = _miners[payout];
        uint256 owed = m.owed;
        if (m.day == today()) shares = m.shares;
        else owed += m.shares * reward(m.day);
        (ready,) = _split(payout, owed);
    }

    /// @notice Whom a model's proofs pay, or 0 if the next proof decides it.
    function payoutOf(bytes32 commitmentId) external view returns (address) {
        AntHill hill = hillOf[commitmentId];
        return address(hill) != address(0) && _stands(hill) ? hill.payout() : address(0);
    }

    /// @dev Consensus time. A rehearsal against the real token service cannot move it, so it overrides this.
    function _now() internal view virtual returns (uint256) {
        return block.timestamp;
    }

    function _done(int64 code) private pure {
        if (code != SUCCESS) revert TokenService(code);
    }
}

/// @title AntHill: one model's place in the mine
/// @notice It knows whom the model's proofs pay, which versions have shown that, and which proofs have counted.
/// @dev Hedera lets a contract keep 16,384,000 words and no more. With a hill for each model, that limits the proofs
///      of one model, and not those of everybody together.
contract AntHill {
    address private immutable MINE = msg.sender;
    address public payout;
    mapping(bytes32 program => bool) public provenWith;
    mapping(bytes32 inputHash => bool) public counted;

    error NotTheMine();

    modifier onlyMine() {
        if (msg.sender != MINE) revert NotTheMine();
        _;
    }

    function pay(address payout_, bytes32 program) external onlyMine {
        payout = payout_;
        provenWith[program] = true;
    }

    /// @return Whether this proof is new. From now on it is not.
    function count(bytes32 inputHash) external onlyMine returns (bool) {
        if (counted[inputHash]) return false;
        counted[inputHash] = true;
        return true;
    }
}
