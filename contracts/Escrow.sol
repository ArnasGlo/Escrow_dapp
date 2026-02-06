// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

contract Escrow {
    address public seller;
    address public buyer;
    address public inspector;
    uint256 public amount;
    uint256 public deadline;
    bool public isReleased;
    bool public isApproved;
    bool public isCompleted;
    bool public isRefunded;

    modifier onlyBuyer() {
        require(msg.sender == buyer, "Only buyer can call");
        _;
    }

    modifier onlyInspector() {
        require(msg.sender == inspector, "Only inspector can call");
        _;
    }

    modifier notCompleted() {
        require(!isCompleted, "Escrow already completed");
        _;
    }

    constructor(
        address _seller,
        address _inspector,
        uint256 _deadlineInMinutes 
    ) payable {
        require(msg.value > 0, "Escrow amount required");
        buyer = msg.sender;
        seller = _seller;
        inspector = _inspector;
        amount = msg.value;
        deadline = block.timestamp + (_deadlineInMinutes * 60);
    }

    function approve() external onlyInspector notCompleted {
        isApproved = true;
    }
    
    function release(uint256 _amount) external onlyBuyer notCompleted {
        require(isApproved, "Not approved by inspector");
        require(_amount > 0, "Amount must be greater than 0");
        require(_amount <= address(this).balance, "Insufficient balance");
        
        payable(seller).transfer(_amount);
        
        if (address(this).balance == 0) {
            isReleased = true;
            isCompleted = true;
        }
    }

    function releaseAll() external onlyBuyer notCompleted {
        require(isApproved, "Not approved by inspector");
        uint256 balance = address(this).balance;
        require(balance > 0, "No funds to release");
        
        isReleased = true;
        isCompleted = true;
        payable(seller).transfer(balance);
    }

    function refund() external onlyBuyer notCompleted {
        require(block.timestamp > deadline, "Deadline not reached");
        require(!isApproved, "Already approved");
        isRefunded = true;
        isCompleted = true;
        payable(buyer).transfer(address(this).balance);
    }

    function getRemainingBalance() external view returns (uint256) {
        return address(this).balance;
    }

    function getTimeRemaining() external view returns (uint256) {
        if (block.timestamp >= deadline) {
            return 0;
        }
        return deadline - block.timestamp;
    }

    function isDeadlinePassed() external view returns (bool) {
        return block.timestamp > deadline;
    }
}