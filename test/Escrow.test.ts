import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { network } from "hardhat";
import { parseEther } from "viem";
import hre from "hardhat";

describe("Escrow", async function () {
  const { viem, networkHelpers } = await network.connect();
  const publicClient = await viem.getPublicClient();

  async function deployEscrowFixture() {
    const [buyer, seller, inspector, other] = await viem.getWalletClients();

    const escrowAmount = parseEther("1");
    const deadlineInMinutes = 2n;

    const escrow = await viem.deployContract("Escrow", [
      seller.account.address,
      inspector.account.address,
      deadlineInMinutes
    ], {
      value: escrowAmount,
      client: { wallet: buyer }
    });

    return { escrow, buyer, seller, inspector, other, escrowAmount, deadlineInMinutes };
  }

  describe("Deployment", async function () {
    it("Should set the correct buyer, seller, and inspector", async function () {
      const { escrow, buyer, seller, inspector } = await deployEscrowFixture();

      assert.equal((await escrow.read.buyer()).toLowerCase(), buyer.account.address.toLowerCase());
      assert.equal((await escrow.read.seller()).toLowerCase(), seller.account.address.toLowerCase());
      assert.equal((await escrow.read.inspector()).toLowerCase(), inspector.account.address.toLowerCase());
    });

    it("Should set the correct amount", async function () {
      const { escrow, escrowAmount } = await deployEscrowFixture();
      assert.equal(await escrow.read.amount(), escrowAmount);
    });

    it("Should receive the escrow amount", async function () {
      const { escrow, escrowAmount } = await deployEscrowFixture();
      const balance = await publicClient.getBalance({ address: escrow.address });
      assert.equal(balance, escrowAmount);
    });

    it("Should set deadline based on minutes", async function () {
      const { escrow, deadlineInMinutes } = await deployEscrowFixture();
      
      const currentBlock = await publicClient.getBlock();
      const deadline = await escrow.read.deadline();
      const expectedDeadline = currentBlock.timestamp + (deadlineInMinutes * 60n);
      
      // Allow 5 second tolerance for block mining time
      assert.ok(deadline >= expectedDeadline - 5n && deadline <= expectedDeadline + 5n);
    });

    it("Should calculate remaining balance correctly", async function () {
      const { escrow, escrowAmount } = await deployEscrowFixture();
      const remainingBalance = await escrow.read.getRemainingBalance();
      assert.equal(remainingBalance, escrowAmount);
    });
  });

  describe("Approval", async function () {
    it("Should allow inspector to approve", async function () {
      const { escrow, inspector } = await deployEscrowFixture();

      await escrow.write.approve({ account: inspector.account });
      assert.equal(await escrow.read.isApproved(), true);
    });

    it("Should not allow non-inspector to approve", async function () {
      const { escrow, buyer } = await deployEscrowFixture();

      await assert.rejects(
        async () => {
          await escrow.write.approve({ account: buyer.account });
        },
        /Only inspector can call/
      );
    });

    it("Should not allow approval after completion", async function () {
      const { escrow, buyer, inspector } = await deployEscrowFixture();

      // Complete the escrow first
      await escrow.write.approve({ account: inspector.account });
      await escrow.write.releaseAll({ account: buyer.account });

      // Try to approve again
      await assert.rejects(
        async () => {
          await escrow.write.approve({ account: inspector.account });
        },
        /Escrow already completed/
      );
    });
  });

  describe("Custom Amount Release", async function () {
    it("Should allow buyer to release custom amount after approval", async function () {
      const { escrow, buyer, seller, inspector, escrowAmount } = await deployEscrowFixture();

      const initialBalance = await publicClient.getBalance({
        address: seller.account.address
      });

      await escrow.write.approve({ account: inspector.account });
      
      const releaseAmount = parseEther("0.5"); // Release half
      await escrow.write.release([releaseAmount], { account: buyer.account });

      const finalBalance = await publicClient.getBalance({
        address: seller.account.address
      });

      const remainingBalance = await escrow.read.getRemainingBalance();

      assert.equal(await escrow.read.isReleased(), false); // Not fully released yet
      assert.equal(await escrow.read.isCompleted(), false); // Not completed yet
      assert.equal(finalBalance - initialBalance, releaseAmount);
      assert.equal(remainingBalance, escrowAmount - releaseAmount);
    });

    it("Should allow multiple partial releases", async function () {
      const { escrow, buyer, seller, inspector, escrowAmount } = await deployEscrowFixture();

      await escrow.write.approve({ account: inspector.account });
      
      const firstRelease = parseEther("0.3");
      const secondRelease = parseEther("0.4");
      
      await escrow.write.release([firstRelease], { account: buyer.account });
      let remainingBalance = await escrow.read.getRemainingBalance();
      assert.equal(remainingBalance, escrowAmount - firstRelease);
      
      await escrow.write.release([secondRelease], { account: buyer.account });
      remainingBalance = await escrow.read.getRemainingBalance();
      assert.equal(remainingBalance, escrowAmount - firstRelease - secondRelease);
      
      assert.equal(await escrow.read.isCompleted(), false); // Still has funds remaining
    });

    it("Should mark as completed when all funds released via custom amounts", async function () {
      const { escrow, buyer, inspector, escrowAmount } = await deployEscrowFixture();

      await escrow.write.approve({ account: inspector.account });
      
      // Release all funds in parts
      await escrow.write.release([parseEther("0.5")], { account: buyer.account });
      await escrow.write.release([parseEther("0.5")], { account: buyer.account });

      const remainingBalance = await escrow.read.getRemainingBalance();
      
      assert.equal(remainingBalance, 0n);
      assert.equal(await escrow.read.isReleased(), true);
      assert.equal(await escrow.read.isCompleted(), true);
    });

    it("Should not allow release without approval", async function () {
      const { escrow, buyer } = await deployEscrowFixture();

      await assert.rejects(
        async () => {
          await escrow.write.release([parseEther("0.5")], { account: buyer.account });
        },
        /Not approved by inspector/
      );
    });

    it("Should not allow release of more than remaining balance", async function () {
      const { escrow, buyer, inspector } = await deployEscrowFixture();

      await escrow.write.approve({ account: inspector.account });

      await assert.rejects(
        async () => {
          await escrow.write.release([parseEther("2")], { account: buyer.account });
        },
        /Insufficient balance/
      );
    });

    it("Should not allow zero amount release", async function () {
      const { escrow, buyer, inspector } = await deployEscrowFixture();

      await escrow.write.approve({ account: inspector.account });

      await assert.rejects(
        async () => {
          await escrow.write.release([parseEther("0")], { account: buyer.account });
        },
        /Amount must be greater than 0/
      );
    });

    it("Should not allow non-buyer to release", async function () {
      const { escrow, inspector, other } = await deployEscrowFixture();

      await escrow.write.approve({ account: inspector.account });

      await assert.rejects(
        async () => {
          await escrow.write.release([parseEther("0.5")], { account: other.account });
        },
        /Only buyer can call/
      );
    });
  });

  describe("Release All", async function () {
    it("Should allow buyer to release all funds at once after approval", async function () {
      const { escrow, buyer, seller, inspector, escrowAmount } = await deployEscrowFixture();

      const initialBalance = await publicClient.getBalance({
        address: seller.account.address
      });

      await escrow.write.approve({ account: inspector.account });
      await escrow.write.releaseAll({ account: buyer.account });

      const finalBalance = await publicClient.getBalance({
        address: seller.account.address
      });

      assert.equal(await escrow.read.isReleased(), true);
      assert.equal(await escrow.read.isCompleted(), true);
      assert.equal(finalBalance - initialBalance, escrowAmount);
      assert.equal(await escrow.read.getRemainingBalance(), 0n);
    });

    it("Should allow release all after partial releases", async function () {
      const { escrow, buyer, seller, inspector, escrowAmount } = await deployEscrowFixture();

      await escrow.write.approve({ account: inspector.account });
      
      // Release part
      await escrow.write.release([parseEther("0.3")], { account: buyer.account });
      
      const initialBalance = await publicClient.getBalance({
        address: seller.account.address
      });
      
      // Release all remaining
      await escrow.write.releaseAll({ account: buyer.account });
      
      const finalBalance = await publicClient.getBalance({
        address: seller.account.address
      });
      const remainingAfterPartial = escrowAmount - parseEther("0.3");
      
      assert.equal(finalBalance - initialBalance, remainingAfterPartial);
      assert.equal(await escrow.read.isCompleted(), true);
      assert.equal(await escrow.read.getRemainingBalance(), 0n);
    });

    it("Should not allow release all without approval", async function () {
      const { escrow, buyer } = await deployEscrowFixture();

      await assert.rejects(
        async () => {
          await escrow.write.releaseAll({ account: buyer.account });
        },
        /Not approved by inspector/
      );
    });

    it("Should not allow release all when no funds remain", async function () {
      const { escrow, buyer, inspector } = await deployEscrowFixture();

      await escrow.write.approve({ account: inspector.account });
      await escrow.write.releaseAll({ account: buyer.account });

      await assert.rejects(
        async () => {
          await escrow.write.releaseAll({ account: buyer.account });
        },
        /Escrow already completed/
      );
    });
  });

  describe("Refund", async function () {
    it("Should allow buyer to refund after deadline without approval", async function () {
      const { escrow, buyer, deadlineInMinutes } = await deployEscrowFixture();

      // Increase time by more than the deadline (2 minutes + 1 second)
      await networkHelpers.time.increase((deadlineInMinutes * 60n) + 1n);
      await networkHelpers.mine();

      const initialBalance = await publicClient.getBalance({
        address: buyer.account.address
      });

      const tx = await escrow.write.refund({ account: buyer.account });

      // Get the transaction receipt to calculate gas cost
      const receipt = await publicClient.getTransactionReceipt({ hash: tx });
      const gasCost = receipt.gasUsed * receipt.effectiveGasPrice;

      const finalBalance = await publicClient.getBalance({
        address: buyer.account.address
      });

      assert.equal(await escrow.read.isRefunded(), true);
      assert.equal(await escrow.read.isCompleted(), true);

      // Balance should increase (minus gas costs)
      assert.ok(finalBalance > initialBalance - gasCost);
    });

    it("Should not allow refund before deadline", async function () {
      const { escrow, buyer } = await deployEscrowFixture();

      await assert.rejects(
        async () => {
          await escrow.write.refund({ account: buyer.account });
        },
        /Deadline not reached/
      );
    });

    it("Should not allow refund if already approved", async function () {
      const { escrow, buyer, inspector, deadlineInMinutes } = await deployEscrowFixture();

      // Approve first
      await escrow.write.approve({ account: inspector.account });

      // Move past deadline
      await networkHelpers.time.increase((deadlineInMinutes * 60n) + 1n);
      await networkHelpers.mine();

      await assert.rejects(
        async () => {
          await escrow.write.refund({ account: buyer.account });
        },
        /Already approved/
      );
    });

    it("Should not allow non-buyer to refund", async function () {
      const { escrow, other, deadlineInMinutes } = await deployEscrowFixture();

      await networkHelpers.time.increase((deadlineInMinutes * 60n) + 1n);
      await networkHelpers.mine();

      await assert.rejects(
        async () => {
          await escrow.write.refund({ account: other.account });
        },
        /Only buyer can call/
      );
    });
  });

  describe("Helper Functions", async function () {
    it("Should return correct remaining balance after partial releases", async function () {
      const { escrow, buyer, inspector, escrowAmount } = await deployEscrowFixture();

      await escrow.write.approve({ account: inspector.account });
      
      let remaining = await escrow.read.getRemainingBalance();
      assert.equal(remaining, escrowAmount);
      
      await escrow.write.release([parseEther("0.3")], { account: buyer.account });
      remaining = await escrow.read.getRemainingBalance();
      assert.equal(remaining, escrowAmount - parseEther("0.3"));
      
      await escrow.write.release([parseEther("0.5")], { account: buyer.account });
      remaining = await escrow.read.getRemainingBalance();
      assert.equal(remaining, escrowAmount - parseEther("0.8"));
    });

    it("Should calculate time remaining correctly", async function () {
      const { escrow, deadlineInMinutes } = await deployEscrowFixture();

      const timeRemaining = await escrow.read.getTimeRemaining();
      const expectedTime = deadlineInMinutes * 60n;
      
      // Allow 5 second tolerance
      assert.ok(timeRemaining >= expectedTime - 5n && timeRemaining <= expectedTime);
    });

    it("Should return zero time remaining after deadline", async function () {
      const { escrow, deadlineInMinutes } = await deployEscrowFixture();

      await networkHelpers.time.increase((deadlineInMinutes * 60n) + 10n);
      await networkHelpers.mine();

      const timeRemaining = await escrow.read.getTimeRemaining();
      assert.equal(timeRemaining, 0n);
    });

    it("Should correctly report if deadline has passed", async function () {
      const { escrow, deadlineInMinutes } = await deployEscrowFixture();

      let isPassed = await escrow.read.isDeadlinePassed();
      assert.equal(isPassed, false);

      await networkHelpers.time.increase((deadlineInMinutes * 60n) + 1n);
      await networkHelpers.mine();

      isPassed = await escrow.read.isDeadlinePassed();
      assert.equal(isPassed, true);
    });
  });

  describe("State Management", async function () {
    it("Should prevent double completion via releaseAll", async function () {
      const { escrow, buyer, inspector } = await deployEscrowFixture();

      await escrow.write.approve({ account: inspector.account });
      await escrow.write.releaseAll({ account: buyer.account });

      assert.equal(await escrow.read.isCompleted(), true);

      // Try to approve again after completion
      await assert.rejects(
        async () => {
          await escrow.write.approve({ account: inspector.account });
        },
        /Escrow already completed/
      );
    });

    it("Should prevent actions after refund completion", async function () {
      const { escrow, buyer, inspector, deadlineInMinutes } = await deployEscrowFixture();

      await networkHelpers.time.increase((deadlineInMinutes * 60n) + 1n);
      await networkHelpers.mine();

      await escrow.write.refund({ account: buyer.account });

      assert.equal(await escrow.read.isCompleted(), true);

      // Try to release after refund
      await assert.rejects(
        async () => {
          await escrow.write.approve({ account: inspector.account });
        },
        /Escrow already completed/
      );
    });

    it("Should prevent release after completion via partial releases", async function () {
      const { escrow, buyer, inspector } = await deployEscrowFixture();

      await escrow.write.approve({ account: inspector.account });
      
      // Release all funds in parts to complete
      await escrow.write.release([parseEther("0.5")], { account: buyer.account });
      await escrow.write.release([parseEther("0.5")], { account: buyer.account });

      assert.equal(await escrow.read.isCompleted(), true);

      // Try to release more
      await assert.rejects(
        async () => {
          await escrow.write.release([parseEther("0.1")], { account: buyer.account });
        },
        /Escrow already completed/
      );
    });
  });

  describe("Edge Cases", async function () {
    it("Should handle very small releases", async function () {
      const { escrow, buyer, seller, inspector } = await deployEscrowFixture();

      await escrow.write.approve({ account: inspector.account });
      
      const initialBalance = await publicClient.getBalance({
        address: seller.account.address
      });
      
      const tinyAmount = parseEther("0.001"); // 0.001 ETH
      await escrow.write.release([tinyAmount], { account: buyer.account });
      
      const finalBalance = await publicClient.getBalance({
        address: seller.account.address
      });
      
      assert.equal(finalBalance - initialBalance, tinyAmount);
    });

    it("Should handle release of exact remaining balance", async function () {
      const { escrow, buyer, inspector, escrowAmount } = await deployEscrowFixture();

      await escrow.write.approve({ account: inspector.account });
      
      await escrow.write.release([parseEther("0.7")], { account: buyer.account });
      
      const remaining = await escrow.read.getRemainingBalance();
      
      // Release exact remaining amount
      await escrow.write.release([remaining], { account: buyer.account });
      
      assert.equal(await escrow.read.getRemainingBalance(), 0n);
      assert.equal(await escrow.read.isCompleted(), true);
    });
  });
});