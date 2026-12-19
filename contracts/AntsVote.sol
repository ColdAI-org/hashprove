// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.28;

/// @notice What a token of Hedera's token service answers at its own address: ERC-20, and `associate` (HIP-719).
interface IAnts {
    function totalSupply() external view returns (uint256);
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
    function associate() external returns (uint256 responseCode);
}

/// @title AntsVote: which versions of FlashProve count in the mine
/// @notice Anthropic may publish further versions of FlashProve, and each needs a checking program of its own. This
///         contract says which programs count for $ANTS, and nothing else. The supply, the halving and the commission
///         stand in the mine, where nobody can change them.
///
///         ADDING A VERSION TAKES TWO. Only the project's `proposer` can propose one, and only $ANTS holders can
///         accept it. A vote runs for 14 days, but yes only for 12, so that those who are against have the last word.
///         The votes are tokens, and they stay locked here until it ends. It passes with more yes than no, if the
///         yes make up at least a tenth of all $ANTS minted so far. Then everybody has 11 more weeks to look at the
///         program before it counts.
///
///         STOPPING ONE TAKES ONE. Whoever can make false proofs for a broken program would mint more than everybody
///         else, and win any vote about it. So the proposer alone can drop a program, at once, but never the last
///         one that counts.
///
///         WHAT THIS CANNOT PROMISE. With a tenth of the $ANTS, and nobody against it, the project can accept its own
///         proposal and then drop all other versions. If only the project could use the new one, it would mine alone,
///         13 weeks after the proposal at the earliest. And nobody can stop the mine: if the last version turns out
///         broken, or HashProve itself, false proofs earn $ANTS until a better version is accepted, and those who make
///         them can vote against it.
contract AntsVote {
    struct Version {
        bytes32 program;
        uint16 verdicts; // which of the program's verdicts count, as HashProve's mask
        uint64 from; // when it starts to count
    }

    struct Vote {
        bytes32 program;
        uint16 verdicts;
        uint64 endsAt;
        bool closed;
        bool passed;
        uint64 yes;
        uint64 no;
        string about;
    }

    event VersionListed(bytes32 indexed program, uint16 verdicts, uint256 from);
    event VersionDropped(bytes32 indexed program);
    event VoteOpened(uint256 indexed id, bytes32 indexed program);
    event Voted(uint256 indexed id, address indexed voter, bool yes, uint256 amount);
    event VoteClosed(uint256 indexed id, bool passed);
    event Unlocked(uint256 indexed id, address indexed voter, uint256 amount);

    error BadVersion();
    error NotTheProposer();
    error NotListed();
    error LastVersion();
    error VoteNotClosed();
    error VoteIsOver();
    /// @dev In the last two days of a vote, only no is possible.
    error TooLateForYes();
    error VoteIsRunning();
    error NothingLocked();
    error TokenRefused();

    uint256 public constant VOTING = 14 days;
    uint256 public constant LAST_WORD = 2 days;
    uint256 public constant NOTICE = 77 days;
    /// @notice The yes must make up one part in so many of all $ANTS.
    uint256 public constant QUORUM = 10;

    uint16 private constant ALL_VERDICTS = 6; // YES and WITHIN LIMITS: HashProve takes no others
    uint256 private constant SUCCESS = 22;

    IAnts public immutable token;
    /// @notice Who proposes and drops. If it is 0, the first versions are the only ones for good.
    address public immutable proposer;

    Version[] private _versions;
    Vote[] private _votes;
    /// @notice What a voter gets back once the vote is over.
    mapping(uint256 id => mapping(address voter => uint256)) public locked;

    /// @param first The versions that count from the start. Their `from` is ignored.
    constructor(IAnts token_, address proposer_, Version[] memory first) {
        token = token_;
        proposer = proposer_;
        if (first.length == 0) revert BadVersion();
        for (uint256 i = 0; i < first.length; i++) {
            _mustBeNew(first[i].program, first[i].verdicts);
            _list(first[i].program, first[i].verdicts, 0);
        }
        // An account on Hedera takes only tokens that it is associated with.
        if (proposer_ != address(0) && token_.associate() != SUCCESS) revert TokenRefused();
    }

    // -------------------------------------------------------------------------------------------- votes

    /// @notice Opens a vote on a new version. One vote runs at a time.
    /// @param about Where the program's source, its build and its audits are.
    function propose(bytes32 program, uint16 verdicts, string calldata about) external returns (uint256 id) {
        if (msg.sender != proposer) revert NotTheProposer();
        id = _votes.length;
        if (id != 0 && !_votes[id - 1].closed) revert VoteNotClosed();
        _mustBeNew(program, verdicts);
        Vote storage v = _votes.push();
        v.program = program;
        v.verdicts = verdicts;
        v.endsAt = uint64(_now() + VOTING);
        v.about = about;
        emit VoteOpened(id, program);
    }

    /// @notice Votes with $ANTS, one vote for each unit. `approve` the amount for this contract first. It comes back
    ///         with `unlock` when the vote is over. Votes cannot be taken back, but more can be added. Tokens that are
    ///         simply sent to this contract are lost.
    function vote(uint256 id, bool yes, uint64 amount) external {
        Vote storage v = _votes[id];
        if (_now() >= v.endsAt) revert VoteIsOver();
        if (yes && _now() >= v.endsAt - LAST_WORD) revert TooLateForYes();
        if (yes) v.yes += amount;
        else v.no += amount;
        locked[id][msg.sender] += amount;
        emit Voted(id, msg.sender, yes, amount);
        if (amount == 0 || !token.transferFrom(msg.sender, address(this), amount)) revert TokenRefused();
    }

    /// @notice Counts the votes once the time is up. Anybody may call it.
    function close(uint256 id) public {
        Vote storage v = _votes[id];
        if (_now() < v.endsAt) revert VoteIsRunning();
        if (v.closed) revert VoteIsOver();
        v.closed = true;
        v.passed = v.yes > v.no && v.yes * QUORUM >= token.totalSupply();
        emit VoteClosed(id, v.passed);
        if (v.passed) _list(v.program, v.verdicts, _now() + NOTICE);
    }

    /// @notice Counts the last vote if its time is up and nobody has. The mine calls it before it mints: otherwise a
    ///         claim could still raise the number that the yes must reach.
    function settle() external {
        uint256 n = _votes.length;
        if (n != 0 && !_votes[n - 1].closed && _now() >= _votes[n - 1].endsAt) close(n - 1);
    }

    /// @notice Gives a voter's tokens back once the vote is over. Anybody may call it.
    function unlock(uint256 id, address voter) external {
        if (_now() < _votes[id].endsAt) revert VoteIsRunning();
        uint256 amount = locked[id][voter];
        if (amount == 0) revert NothingLocked();
        locked[id][voter] = 0;
        emit Unlocked(id, voter, amount);
        if (!token.transfer(voter, amount)) revert TokenRefused();
    }

    // -------------------------------------------------------------------------------------------- versions

    /// @notice Takes a version off the list at once. What its proofs have earned stays. Whom they made a model pay
    ///         counts no longer. It can come back by a vote.
    function drop(bytes32 program) external {
        if (msg.sender != proposer) revert NotTheProposer();
        uint256 others; // that count now
        uint256 place = type(uint256).max;
        for (uint256 i = 0; i < _versions.length; i++) {
            if (_versions[i].program == program) place = i;
            else if (_now() >= _versions[i].from) others++;
        }
        if (place == type(uint256).max) revert NotListed();
        if (others == 0) revert LastVersion();
        _versions[place] = _versions[_versions.length - 1];
        _versions.pop();
        emit VersionDropped(program);
    }

    /// @return Which verdicts of a program count now, as HashProve's mask. 0 if the program doesn't count.
    function verdictsOf(bytes32 program) external view returns (uint16) {
        for (uint256 i = 0; i < _versions.length; i++) {
            if (_versions[i].program == program) {
                return _now() < _versions[i].from ? 0 : _versions[i].verdicts;
            }
        }
        return 0;
    }

    /// @notice All versions that count, or will.
    function versions() external view returns (Version[] memory) {
        return _versions;
    }

    /// @notice All votes so far. Their numbers start at 0.
    function votes() external view returns (Vote[] memory) {
        return _votes;
    }

    function _mustBeNew(bytes32 program, uint16 verdicts) private view {
        if (program == 0 || verdicts == 0 || verdicts & ~ALL_VERDICTS != 0) revert BadVersion();
        for (uint256 i = 0; i < _versions.length; i++) {
            if (_versions[i].program == program) revert BadVersion();
        }
    }

    function _list(bytes32 program, uint16 verdicts, uint256 from) private {
        _versions.push(Version(program, verdicts, uint64(from)));
        emit VersionListed(program, verdicts, from);
    }

    /// @dev Consensus time. A rehearsal against the real token service cannot move it, so it overrides this.
    function _now() internal view virtual returns (uint256) {
        return block.timestamp;
    }
}
