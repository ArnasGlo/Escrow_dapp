import { network } from "hardhat";
import { formatEther, parseEther } from "viem";
import hre from "hardhat";

async function main() {
  const { viem } = await network.connect();
  const [sender, seller, inspector] = await viem.getWalletClients();
  const publicClient = await viem.getPublicClient();

  console.log("Deploying Escrow contract...");
  console.log("Buyer (SENDER):", sender.account.address);
  console.log("Seller:", seller.account.address);
  console.log("Inspector:", inspector.account.address);

  const blockNumberBefore = await publicClient.getBlockNumber();
  const blockBefore = await publicClient.getBlock({ blockNumber: blockNumberBefore });
  const gasPrice = await publicClient.getGasPrice();
  const chainId = await publicClient.getChainId();

  console.log(`
╔════════════════════════════════════════════════════════════════╗
║                  PRE-DEPLOYMENT BLOCKCHAIN STATE               ║
╠════════════════════════════════════════════════════════════════╣
║ Chain ID:         ${chainId}
║ Current Block:    ${blockNumberBefore}
║ Block Timestamp:  ${new Date(Number(blockBefore.timestamp) * 1000).toISOString()}
║ Gas Price:        ${formatEther(gasPrice)} ETH (${gasPrice} wei)
║ Block Hash:       ${blockBefore.hash}
╚════════════════════════════════════════════════════════════════╝
  `);

  const escrowAmount = parseEther("15.0");
  const deadlineInMinutes = 1;
  
  const artifact = await hre.artifacts.readArtifact("Escrow");
  
  const hash = await sender.deployContract({
    abi: artifact.abi,
    bytecode: artifact.bytecode as `0x${string}`,
    args: [
      seller.account.address,
      inspector.account.address,
      BigInt(deadlineInMinutes)
    ],
    value: escrowAmount,
  });


  const receipt = await publicClient.waitForTransactionReceipt({ hash });

  const contractAddress = receipt.contractAddress;
  if (!contractAddress) {
    throw new Error("Contract deployment failed - no address returned");
  }

  const deploymentTx = await publicClient.getTransaction({ hash });

  const blockNumberAfter = await publicClient.getBlockNumber();
  const blockAfter = await publicClient.getBlock({ blockNumber: receipt.blockNumber });

  console.log(`
╔════════════════════════════════════════════════════════════════╗
║                  ESCROW CONTRACT DEPLOYED                      ║
╠════════════════════════════════════════════════════════════════╣
║ Contract Address: ${contractAddress}
║ Escrow Amount:    ${formatEther(escrowAmount)} ETH
║ Deadline:         ${deadlineInMinutes} minutes from deployment
╠════════════════════════════════════════════════════════════════╣


╔════════════════════════════════════════════════════════════════╗
║                  TRANSACTION DETAILS                           ║
╠════════════════════════════════════════════════════════════════╣
║ Tx Hash:          ${receipt.transactionHash}
║ Block Number:     ${receipt.blockNumber}
║ Block Hash:       ${receipt.blockHash}
║ Gas Used:         ${receipt.gasUsed}
║ Effective Gas:    ${receipt.effectiveGasPrice} wei
║ Total Cost:       ${formatEther(receipt.gasUsed * receipt.effectiveGasPrice)} ETH
║ Status:           ${receipt.status === 'success' ? '✓ Success' : '✗ Failed'}
║ From:             ${deploymentTx.from}
║ Nonce:            ${deploymentTx.nonce}
╠════════════════════════════════════════════════════════════════╣
║                  BLOCKCHAIN STATE CHANGES                      ║
╠════════════════════════════════════════════════════════════════╣
║ Blocks Created:   ${blockNumberAfter - blockNumberBefore}
║ Current Block:    ${blockNumberAfter}
║ Block Timestamp:  ${new Date(Number(blockAfter.timestamp) * 1000).toISOString()}
║ Confirmations:    ${blockNumberAfter - receipt.blockNumber}
╚════════════════════════════════════════════════════════════════╝
  `);

  const escrow = await viem.getContractAt("Escrow", contractAddress);

  const contractBalance = await publicClient.getBalance({ 
    address: contractAddress 
  });
  
  const contractDeadline = await escrow.read.deadline();
  const deadlineDate = new Date(Number(contractDeadline) * 1000);

  console.log(`
╔════════════════════════════════════════════════════════════════╗
║                  CONTRACT STATE                                ║
╠════════════════════════════════════════════════════════════════╣
║ Contract Balance: ${formatEther(contractBalance)} ETH
║ Buyer:            ${await escrow.read.buyer()}
║ Seller:           ${await escrow.read.seller()}
║ Inspector:        ${await escrow.read.inspector()}
║ Deadline:         ${deadlineDate.toISOString()}
║ Is Approved:      ${await escrow.read.isApproved()}
║ Is Released:      ${await escrow.read.isReleased()}
║ Is Completed:     ${await escrow.read.isCompleted()}
╚════════════════════════════════════════════════════════════════╝
  `);
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });