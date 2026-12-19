// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.28;

import {AntsMine} from "../contracts/AntsMine.sol";
import {AntsVote, IAnts} from "../contracts/AntsVote.sol";
import {HashProve} from "../contracts/HashProve.sol";
import {FakeRates, FakeToken, FakeTokenService, Vm} from "./AntsMine.t.sol";
import {YesVerifier} from "./HashProve.t.sol";

/// A token that says no without failing.
contract NoToken {
    bool public good = true;

    function set(bool good_) external {
        good = good_;
    }

    function associate() external pure returns (uint256) {
        return 22;
    }

    function transfer(address, uint256) external view returns (bool) {
        return good;
    }

    function transferFrom(address, address, uint256) external view returns (bool) {
        return good;
    }
}

contract AntsVoteTest {
    Vm private constant vm = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));
    FakeTokenService private constant HTS = FakeTokenService(address(0x167));
    uint256 private constant NOW = 1_800_014_400;
    bytes32 private constant OLD = keccak256("FlashProve 0.16");
    bytes32 private constant CURRENT = keccak256("FlashProve 2");
    bytes32 private constant NEXT = keccak256("FlashProve 3");
    address private constant TEAM = address(0x7EA);
    address private constant ANN = address(0xA11);
    address private constant BOB = address(0xB0B);
    address private constant EVE = address(0xE7E);

    AntsMine private mine;
    AntsVote private vote;
    address private ants;

    function setUp() public {
        vm.chainId(296);
        vm.warp(NOW);
        vm.etch(address(0x167), type(FakeTokenService).runtimeCode);
        vm.etch(address(0x168), type(FakeRates).runtimeCode);
        vm.etch(address(0x1001), type(FakeToken).runtimeCode);
        vm.deal(TEAM, 1);
        mine = new AntsMine{value: 20e8}(
            new HashProve(new YesVerifier()), first(), TEAM, NOW / 1 days * 1 days, TEAM, ""
        );
        vote = mine.vote();
        ants = mine.token();
        HTS.give(ants, ANN, 600);
        HTS.give(ants, BOB, 400);
    }

    receive() external payable {}

    // ------------------------------------------------------------------------------------------- tools

    function first() private pure returns (AntsVote.Version[] memory v) {
        v = new AntsVote.Version[](2);
        v[0] = AntsVote.Version(OLD, 2, 0);
        v[1] = AntsVote.Version(CURRENT, 6, 99); // `from` is ignored
    }

    function propose(bytes32 program) private returns (uint256) {
        vm.prank(TEAM);
        return vote.propose(program, 6, "hcs://1/0.0.1234567");
    }

    function cast(address who, uint256 id, bool yes, uint64 amount) private {
        vm.prank(who);
        FakeToken(ants).approve(address(vote), amount);
        vm.prank(who);
        vote.vote(id, yes, amount);
    }

    /// A proof with a plain YES, for "model" and the output "o".
    function yesFor(bytes32 input) private pure returns (bytes memory) {
        bytes memory pv = abi.encodePacked(
            bytes8(0x4650563100010000), uint64(1) << 56, bytes32("model"), input, bytes32("o"), bytes16(0)
        );
        return abi.encode(pv, new bytes(356));
    }

    /// The whole way to a version that is accepted.
    function accept(bytes32 program) private returns (uint256 id) {
        id = propose(program);
        cast(ANN, id, true, 600);
        vm.warp(block.timestamp + 14 days);
        vote.close(id);
        vote.unlock(id, ANN);
    }

    function balance(address who) private view returns (uint256) {
        return HTS.balanceOf(ants, who);
    }

    function eq(uint256 a, uint256 b, string memory what) private pure {
        require(a == b, what);
    }

    // ------------------------------------------------------------------------------------------- the list

    function test_TheFirstVersionsCountFromTheStart() public view {
        eq(vote.verdictsOf(OLD), 2, "YES");
        eq(vote.verdictsOf(CURRENT), 6, "YES and WITHIN LIMITS");
        eq(vote.verdictsOf(NEXT), 0, "nothing else");
        eq(vote.versions().length, 2, "two");
        require(address(vote.token()) == ants && vote.proposer() == TEAM, "setup");
    }

    function test_AVersionMustBeNewAndMakeSense() public {
        uint16[5] memory wrong = [uint16(0), 1, 7, 8, 0x8002];
        vm.warp(NOW);
        for (uint256 i; i < 5; i++) {
            vm.prank(TEAM);
            vm.expectRevert(AntsVote.BadVersion.selector);
            vote.propose(NEXT, wrong[i], "");
            AntsVote.Version[] memory v = first();
            v[1].verdicts = wrong[i];
            vm.expectRevert(AntsVote.BadVersion.selector);
            new AntsVote(IAnts(ants), TEAM, v);
        }
        bytes32[3] memory programs = [bytes32(0), OLD, CURRENT];
        for (uint256 i; i < 3; i++) {
            vm.prank(TEAM);
            vm.expectRevert(AntsVote.BadVersion.selector);
            vote.propose(programs[i], 2, "");
        }
        AntsVote.Version[] memory twice = first();
        twice[1].program = OLD;
        vm.expectRevert(AntsVote.BadVersion.selector);
        new AntsVote(IAnts(ants), TEAM, twice);
        vm.expectRevert(AntsVote.BadVersion.selector);
        new AntsVote(IAnts(ants), TEAM, new AntsVote.Version[](0));
    }

    // ------------------------------------------------------------------------------------------- votes

    function test_HoldersAcceptAVersionAndItCountsElevenWeeksLater() public {
        uint256 id = propose(NEXT);
        cast(ANN, id, true, 600);
        cast(BOB, id, false, 400);
        vm.warp(NOW + 14 days - 1);
        vm.expectRevert(AntsVote.VoteIsRunning.selector);
        vote.close(id);
        vm.warp(NOW + 14 days);
        vm.prank(EVE);
        vote.close(id);
        AntsVote.Version memory v = vote.versions()[2];
        require(v.program == NEXT && v.verdicts == 6, "listed");
        eq(v.from, NOW + 91 days, "a quarter after the proposal");
        eq(vote.verdictsOf(NEXT), 0, "not yet");
        vm.warp(NOW + 91 days - 1);
        eq(vote.verdictsOf(NEXT), 0, "still not");
        uint256 due = mine.commission();
        vm.expectRevert(AntsMine.NotAVersion.selector);
        mine.mine{value: due}("model", NEXT, "i", "o", "", ANN);
        vm.warp(NOW + 91 days);
        eq(vote.verdictsOf(NEXT), 6, "now");
        vm.expectRevert(
            abi.encodeWithSelector(AntsMine.ProofRefused.selector, HashProve.Status.MalformedBundle)
        );
        mine.mine{value: due}("model", NEXT, "i", "o", "", ANN); // the mine asks HashProve about it
        eq(vote.verdictsOf(OLD) + vote.verdictsOf(CURRENT), 8, "and the others go on");
    }

    function test_TheYesMustOutweighTheNo() public {
        uint256 id = propose(NEXT);
        cast(ANN, id, true, 400);
        cast(BOB, id, false, 400);
        vm.warp(NOW + 14 days);
        vote.close(id);
        eq(vote.versions().length, 2, "a draw changes nothing");
        id = propose(NEXT); // it may be asked again
        eq(id, 1, "the next vote");
        vote.unlock(0, ANN);
        vote.unlock(0, BOB);
        cast(ANN, id, true, 201);
        cast(BOB, id, false, 200);
        vm.warp(NOW + 28 days);
        vote.close(id);
        eq(vote.versions().length, 3, "one more is enough");
    }

    function test_ATenthOfAllAntsMustSayYes() public {
        uint256 id = propose(NEXT);
        cast(ANN, id, true, 99);
        cast(BOB, id, false, 50);
        vm.warp(NOW + 14 days);
        vote.close(id);
        eq(vote.versions().length, 2, "99 of 1,000 are too few, however many say no");
        require(vote.votes()[id].closed && !vote.votes()[id].passed, "and it says so");
        id = propose(NEXT);
        cast(ANN, id, true, 100);
        vm.warp(NOW + 28 days);
        HTS.give(ants, EVE, 1);
        vote.close(id);
        eq(vote.versions().length, 2, "and so are 100 of 1,001");
        id = propose(NEXT);
        cast(ANN, id, true, 100);
        cast(ANN, id, true, 1); // votes can be added
        vm.warp(NOW + 42 days);
        vote.close(id);
        eq(vote.versions().length, 3, "101 are not");
        require(vote.votes()[id].passed, "passed");
    }

    function test_AntsAreLockedUntilTheVoteIsOver() public {
        uint256 id = propose(NEXT);
        cast(ANN, id, true, 500);
        eq(balance(ANN), 100, "locked");
        eq(balance(address(vote)), 500, "here");
        vm.prank(ANN);
        vm.expectRevert();
        vote.vote(id, true, 500); // the same ants again
        vm.warp(NOW + 14 days - 1);
        vm.expectRevert(AntsVote.VoteIsRunning.selector);
        vote.unlock(id, ANN);
        vm.warp(NOW + 14 days);
        vm.prank(EVE);
        vote.unlock(id, ANN);
        eq(balance(ANN), 600, "back with Ann, whoever asks");
        vm.expectRevert(AntsVote.NothingLocked.selector);
        vote.unlock(id, ANN);
        vm.prank(EVE);
        vm.expectRevert(AntsVote.NothingLocked.selector);
        vote.unlock(id, EVE);
        vote.close(id);
        eq(vote.versions().length, 3, "her votes count all the same");
    }

    function test_NobodyVotesAfterTheEndAndNobodyCountsTwice() public {
        uint256 id = propose(NEXT);
        cast(ANN, id, true, 100);
        vm.warp(NOW + 14 days);
        vm.prank(BOB);
        FakeToken(ants).approve(address(vote), 400);
        vm.prank(BOB);
        vm.expectRevert(AntsVote.VoteIsOver.selector);
        vote.vote(id, false, 400);
        vote.close(id);
        vm.expectRevert(AntsVote.VoteIsOver.selector);
        vote.close(id);
        eq(vote.versions().length, 3, "listed once");
    }

    function test_ThoseAgainstHaveTheLastWord() public {
        uint256 id = propose(NEXT);
        vm.warp(NOW + 12 days - 1);
        cast(ANN, id, true, 300);
        vm.warp(NOW + 12 days);
        vm.prank(ANN);
        FakeToken(ants).approve(address(vote), 300);
        vm.prank(ANN);
        vm.expectRevert(AntsVote.TooLateForYes.selector);
        vote.vote(id, true, 300);
        vm.warp(NOW + 14 days - 1);
        cast(BOB, id, false, 300);
        vm.warp(NOW + 14 days);
        vm.prank(ANN);
        vm.expectRevert(AntsVote.VoteIsOver.selector);
        vote.vote(id, true, 300);
        vote.close(id);
        eq(vote.versions().length, 2, "a yes that comes late can be answered");
    }

    /// Eve has no ants. After the end of a vote she claims what somebody else has earned, so that there are more.
    function test_AClaimCannotOverturnAVoteThatIsOver() public {
        uint256 due = mine.commission();
        mine.mine{value: due}("model", CURRENT, "i", "o", yesFor("i"), BOB);
        uint256 id = propose(NEXT);
        cast(ANN, id, true, 100);
        vm.warp(NOW + 14 days - 1);
        vote.settle();
        require(!vote.votes()[id].closed, "not before the end");
        vm.warp(NOW + 14 days);
        vm.prank(EVE);
        mine.claim(BOB);
        require(IAnts(ants).totalSupply() > 1_000, "there are more ants now");
        require(vote.votes()[id].closed && vote.votes()[id].passed, "100 of 1,000 said yes when it ended");
        vote.settle(); // nothing to do
        eq(vote.versions().length, 3, "listed once");
    }

    function test_OneVoteAtATime() public {
        uint256 id = propose(NEXT);
        vm.prank(TEAM);
        vm.expectRevert(AntsVote.VoteNotClosed.selector);
        vote.propose("another", 2, "");
        vm.warp(NOW + 14 days);
        vm.prank(TEAM);
        vm.expectRevert(AntsVote.VoteNotClosed.selector);
        vote.propose("another", 2, "");
        vote.close(id);
        eq(propose("another"), 1, "the next one");
        AntsVote.Vote[] memory all = vote.votes();
        require(all.length == 2 && all[0].closed && !all[1].closed, "both are on record");
        require(all[1].program == "another" && all[1].endsAt == NOW + 28 days, "as proposed");
        bytes32 about = keccak256(bytes(all[1].about));
        require(all[1].verdicts == 6 && about == keccak256("hcs://1/0.0.1234567"), "in full");
        vm.expectRevert();
        vote.vote(2, true, 1); // no such vote
    }

    function test_AVoteNeedsAnts() public {
        uint256 id = propose(NEXT);
        vm.prank(ANN);
        vm.expectRevert(AntsVote.TokenRefused.selector);
        vote.vote(id, true, 0);
        vm.prank(ANN);
        vm.expectRevert(abi.encode(292));
        vote.vote(id, true, 1); // not approved
        vm.prank(EVE);
        FakeToken(ants).approve(address(vote), 5);
        vm.prank(EVE);
        vm.expectRevert(abi.encode(178));
        vote.vote(id, true, 5); // not hers
        AntsVote.Vote memory v = vote.votes()[id];
        eq(v.yes + v.no, 0, "none counts");
    }

    /// Random votes, and everybody gets back what they gave.
    function testFuzz_EverybodyGetsTheirAntsBack(uint256 seed) public {
        uint256 id = propose(NEXT);
        uint256 yes;
        uint256 no;
        for (uint256 i; i < 12; i++) {
            seed = uint256(keccak256(abi.encode(seed)));
            address who = seed % 2 == 0 ? ANN : BOB;
            uint64 amount = uint64((seed >> 8) % 60 + 1);
            if (amount > balance(who)) continue;
            bool side = (seed >> 64) % 3 != 0;
            cast(who, id, side, amount);
            if (side) yes += amount;
            else no += amount;
        }
        eq(balance(address(vote)), yes + no, "all votes are here");
        vm.warp(NOW + 14 days);
        vote.close(id);
        AntsVote.Vote memory v = vote.votes()[id];
        require(v.yes == yes && v.no == no, "counted");
        eq(vote.versions().length, yes > no && yes >= 100 ? 3 : 2, "decided");
        if (vote.locked(id, ANN) != 0) vote.unlock(id, ANN);
        if (vote.locked(id, BOB) != 0) vote.unlock(id, BOB);
        require(balance(ANN) == 600 && balance(BOB) == 400 && balance(address(vote)) == 0, "all back");
    }

    function test_NothingIsLostWhileAVoterCannotReceive() public {
        uint256 id = propose(NEXT);
        cast(ANN, id, true, 600);
        HTS.dissociate(ants, ANN);
        vm.warp(NOW + 14 days);
        vm.expectRevert(abi.encode(184));
        vote.unlock(id, ANN);
        eq(vote.locked(id, ANN), 600, "still hers");
        HTS.associate(ants, ANN);
        vote.unlock(id, ANN);
        eq(balance(ANN), 600, "back");
    }

    function test_ATokenThatSaysNoIsNotIgnored() public {
        NoToken token = new NoToken();
        AntsVote other = new AntsVote(IAnts(address(token)), TEAM, first());
        vm.prank(TEAM);
        other.propose(NEXT, 2, "");
        other.vote(0, true, 5);
        token.set(false);
        vm.expectRevert(AntsVote.TokenRefused.selector);
        other.vote(0, true, 5);
        vm.warp(NOW + 14 days);
        vm.expectRevert(AntsVote.TokenRefused.selector);
        other.unlock(0, address(this));
        eq(other.locked(0, address(this)), 5, "nothing is lost");

        HTS.setBusy(true);
        vm.expectRevert(AntsVote.TokenRefused.selector);
        new AntsVote(IAnts(ants), TEAM, first()); // it could never hold a vote
    }

    // ------------------------------------------------------------------------------------------- who may do what

    function test_OnlyTheProposerProposesAndDrops() public {
        address[3] memory others = [ANN, address(mine), address(0)];
        for (uint256 i; i < 3; i++) {
            vm.prank(others[i]);
            vm.expectRevert(AntsVote.NotTheProposer.selector);
            vote.propose(NEXT, 2, "");
            vm.prank(others[i]);
            vm.expectRevert(AntsVote.NotTheProposer.selector);
            vote.drop(OLD);
        }
    }

    function test_TheProposerDropsABrokenVersionAtOnce() public {
        uint256 due = mine.commission();
        mine.mine{value: due}("model", OLD, "i", "o", yesFor("i"), ANN);
        vm.prank(TEAM);
        vote.drop(OLD);
        eq(vote.verdictsOf(OLD), 0, "at once");
        eq(vote.verdictsOf(CURRENT), 6, "the other goes on");
        eq(vote.versions().length, 1, "one is left");
        vm.expectRevert(AntsMine.NotAVersion.selector);
        mine.mine{value: due}("model", OLD, "j", "o", yesFor("j"), ANN);
        vm.warp(NOW + 1 days);
        mine.claim(ANN);
        uint256 reward = mine.pot(0) / 1_000;
        eq(balance(ANN), 600 + reward - reward / 10_000, "what it earned before stays");
        vm.prank(TEAM);
        vm.expectRevert(AntsVote.NotListed.selector);
        vote.drop(OLD);
        vm.prank(TEAM);
        vm.expectRevert(AntsVote.LastVersion.selector);
        vote.drop(CURRENT);
        uint256 id = propose(OLD); // and it can come back by a vote
        eq(id, 0, "the first vote");
    }

    function test_AVersionThatDoesNotCountYetIsNoSubstitute() public {
        accept(NEXT);
        vm.prank(TEAM);
        vote.drop(OLD);
        vm.prank(TEAM);
        vm.expectRevert(AntsVote.LastVersion.selector);
        vote.drop(CURRENT); // or the mine would stand still
        vm.prank(TEAM);
        vote.drop(NEXT); // an accepted one can be dropped before it counts
        vm.warp(NOW + 200 days);
        eq(vote.verdictsOf(NEXT), 0, "and never will");
        eq(vote.verdictsOf(CURRENT), 6, "the last one stays");

        accept(NEXT);
        vm.warp(NOW + 400 days);
        vm.prank(TEAM);
        vote.drop(CURRENT);
        eq(vote.verdictsOf(NEXT), 6, "the new one has taken over");
    }

    function test_WithoutAProposerTheListIsFixed() public {
        HTS.setBusy(true); // it needs no token, so it doesn't ask for one
        AntsVote fixedList = new AntsVote(IAnts(ants), address(0), first());
        vm.expectRevert(AntsVote.NotTheProposer.selector);
        fixedList.propose(NEXT, 2, "");
        vm.expectRevert(AntsVote.NotTheProposer.selector);
        fixedList.drop(OLD);
        eq(fixedList.verdictsOf(OLD), 2, "for good");
    }
}
