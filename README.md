# Escrow DApp

A three-party escrow smart contract (buyer, seller, inspector) built with Solidity and Hardhat 3, plus a plain HTML/JS frontend for interacting with it through MetaMask.

The contract holds a buyer's ETH until an independent inspector approves the deal. The buyer can then release funds to the seller — all at once or in installments — or, if the inspector never approves and a deadline passes, reclaim a full refund.

## How it works

Three roles are fixed at deployment:

- **Buyer** — deploys the contract and funds it with the escrow amount (`msg.value`)
- **Seller** — the intended recipient of the funds
- **Inspector** — a neutral third party who must approve before any funds can move

State machine:

1. **Deployed** — buyer sends ETH along with the seller's and inspector's addresses and a deadline (in minutes)
2. **Approved** — the inspector calls `approve()`; nothing can be released before this
3. **Released** — once approved, the buyer releases funds to the seller, either the full balance (`releaseAll`) or in partial amounts (`release(amount)`), which can be called multiple times
4. **Completed** — set automatically once the contract's balance reaches zero, whether via release or refund; blocks any further state-changing calls
5. **Refunded** — if the deadline passes *without* approval, the buyer can call `refund()` to reclaim the full balance instead

## Contract reference (`contracts/Escrow.sol`)

| Function | Caller | Effect |
|---|---|---|
| `constructor(seller, inspector, deadlineInMinutes)` | buyer (payable) | Deploys and funds the escrow; requires `msg.value > 0` |
| `approve()` | inspector | Marks the escrow as approved; required before any release |
| `release(uint256 amount)` | buyer | Sends a specific amount to the seller; marks the escrow completed once the balance hits zero |
| `releaseAll()` | buyer | Sends the entire remaining balance to the seller in one call |
| `refund()` | buyer | Returns the full balance to the buyer, only after the deadline has passed and only if never approved |
| `getRemainingBalance()` | anyone (view) | Current contract balance |
| `getTimeRemaining()` | anyone (view) | Seconds left until the deadline (0 if passed) |
| `isDeadlinePassed()` | anyone (view) | Whether the deadline has passed |

Guardrails enforced on-chain:
- `onlyBuyer` / `onlyInspector` modifiers restrict the sensitive calls to the correct role
- `notCompleted` blocks any further action once the escrow reaches a terminal state
- `release()` validates the amount is greater than zero and never exceeds the current balance
- `refund()` is only possible after the deadline **and** only if the inspector never approved — an approved escrow can't be refunded, even after the deadline

## Tech stack

| Layer | Technology |
|---|---|
| Smart contract | Solidity ^0.8.28 |
| Dev environment | Hardhat 3 (`@nomicfoundation/hardhat-toolbox-viem`) |
| Testing | Node's native `node:test` runner + `viem`, with `@nomicfoundation/hardhat-network-helpers` for time manipulation |
| Frontend | Static HTML/CSS/JS, `ethers.js` v5, MetaMask (`window.ethereum`) |

## Project structure

```
contracts/         Escrow.sol — the escrow contract
test/               Escrow.test.ts — full test suite (deployment, approval, releases, refund, edge cases)
scripts/            deploy.ts — deploys the contract to a network and logs pre/post-deployment state
frontend/           Standalone HTML/JS UI for connecting a wallet and driving the contract
hardhat.config.ts   Solidity version, optimizer, and network configuration
```

## Getting started

### Requirements

- Node.js 18+ and npm
- MetaMask (or another injected wallet) for the frontend

### Install

```bash
git clone https://github.com/ArnasGlo/Escrow_dapp.git
cd Escrow_dapp
npm install
```

### Run the tests

```bash
npx hardhat test
```

The suite covers deployment state, inspector approval (including rejecting non-inspector callers), partial and full releases, refund eligibility before/after the deadline, and double-completion guards.

### Deploy

Deploy to Hardhat's in-memory simulated network:

```bash
npx hardhat run scripts/deploy.ts
```

The script funds the contract with a sample 15 ETH deposit and a 1-minute deadline, then prints the pre-deployment chain state, the deployed contract's address, and its full on-chain state for verification.

To deploy to Sepolia, set the RPC URL and a funded private key as Hardhat configuration variables, then target the network:

```bash
npx hardhat keystore set SEPOLIA_RPC_URL
npx hardhat keystore set SEPOLIA_PRIVATE_KEY
npx hardhat run scripts/deploy.ts --network sepolia
```

### Run the frontend

The frontend is a single static page that talks to the contract directly through MetaMask — no backend, no build step.

```bash
cd frontend
npm install          # installs ethers.js locally so the page can import it
npx serve .           # or any static file server; opening the file directly won't work (ES module imports need http(s))
```

Then in the browser:
1. Connect MetaMask
2. Paste the deployed contract's address into the input field and load it
3. Depending on which of the three role addresses your connected wallet matches, the relevant actions (approve / release / refund) become available
4. A live countdown shows time remaining until the refund deadline

## License

MIT
