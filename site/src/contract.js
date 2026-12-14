import { createAccount, createClient, isSuccessful } from "genlayer-js";
import { CONTRACT_ADDRESS, NETWORK } from "./config.js";

const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;
const READ_RETRIES = 240;

let readClient = null;
let temporaryClient = null;
let walletClient = null;

// The temporary Studio wallet is generated in the browser and kept in memory only.
let temporaryAccount = null;
let walletAddress = "";

export function contractAddress() {
  return CONTRACT_ADDRESS.trim();
}

export function contractAddressIsSet() {
  return CONTRACT_ADDRESS.trim() !== "";
}

export function isContractConfigured() {
  return ADDRESS_RE.test(contractAddress());
}

export function isAddressValid(value) {
  return ADDRESS_RE.test(value);
}

function temporaryAccountAddress() {
  if (!temporaryAccount) temporaryAccount = createAccount();
  return temporaryAccount.address;
}

export function currentAccount() {
  return walletAddress || temporaryAccountAddress();
}

export function usingWallet() {
  return walletAddress !== "";
}

export async function connectWallet() {
  if (!window.ethereum) {
    throw new Error("No browser wallet found.");
  }
  const accounts = await window.ethereum.request({ method: "eth_requestAccounts" });
  const address = Array.isArray(accounts) ? String(accounts[0] || "") : "";
  if (!ADDRESS_RE.test(address)) {
    throw new Error("The wallet did not share an address.");
  }
  const client = createClient({
    chain: NETWORK,
    account: address,
    provider: window.ethereum,
  });
  await client.connect("studionet");
  walletAddress = address;
  walletClient = client;
  return address;
}

export function useWalletAccount(address) {
  if (!ADDRESS_RE.test(address)) {
    useTemporaryAccount();
    return currentAccount();
  }
  walletAddress = address;
  walletClient = createClient({
    chain: NETWORK,
    account: address,
    provider: window.ethereum,
  });
  return walletAddress;
}

export function useTemporaryAccount() {
  walletAddress = "";
  walletClient = null;
  return temporaryAccountAddress();
}

function getWriteClient() {
  if (walletAddress) {
    if (!walletClient) {
      walletClient = createClient({
        chain: NETWORK,
        account: walletAddress,
        provider: window.ethereum,
      });
    }
    return walletClient;
  }
  if (!temporaryClient) {
    temporaryAccountAddress();
    temporaryClient = createClient({ chain: NETWORK, account: temporaryAccount });
  }
  return temporaryClient;
}

function getReadClient() {
  if (!readClient) {
    readClient = createClient({ chain: NETWORK });
  }
  return readClient;
}

async function readJson(functionName, args) {
  if (!isContractConfigured()) {
    throw new Error("The contract address is not configured.");
  }
  const raw = await getReadClient().readContract({
    address: contractAddress(),
    functionName,
    args,
    transactionHashVariant: "latest-final",
  });
  if (raw === "" || raw === null || raw === undefined) return null;
  if (typeof raw === "object") return raw;
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error("The contract returned a record that could not be read.");
  }
}

// get_history and get_recent return a JSON array of JSON strings.
function parseRecord(raw) {
  if (typeof raw !== "string") return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export async function readUnverifiedLatest(chainId, address) {
  return parseRecord(await readJson("get_unverified_latest", [chainId, address]));
}

export async function readHistory(chainId, address) {
  const list = await readJson("get_history", [chainId, address, 0, 20]);
  return Array.isArray(list) ? list.map(parseRecord).filter(Boolean) : [];
}

export async function readRecent() {
  const list = await readJson("get_recent", [20]);
  return Array.isArray(list) ? list.map(parseRecord).filter(Boolean) : [];
}

const CHECK_READ_ATTEMPTS = 6;
const CHECK_READ_DELAY_MS = 1000;

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function readCheck(checkId) {
  return parseRecord(await readJson("get_check", [checkId]));
}

async function readCheckWithRetry(checkId) {
  const expectedId = checkId.toLowerCase();
  for (let attempt = 0; attempt < CHECK_READ_ATTEMPTS; attempt += 1) {
    if (attempt > 0) await delay(CHECK_READ_DELAY_MS);
    try {
      const record = await readCheck(expectedId);
      if (record && String(record.check_id || "").toLowerCase() === expectedId) {
        return record;
      }
    } catch {
      // Retry transient read errors and indexing lag up to CHECK_READ_ATTEMPTS.
    }
  }
  throw new Error(
    `The transaction was accepted, but check_id ${expectedId} could not be read yet. Look it up again in a minute.`
  );
}

function transactionStatus(tx) {
  return String(tx?.statusName ?? tx?.status ?? "").toUpperCase();
}

// genlayer-js 2.2.0 exposes the consensus result as `resultName`.
const CONSENSUS_RESULTS = {
  "0": "IDLE",
  "1": "MAJORITY_AGREE",
  "2": "MAJORITY_DISAGREE",
  "3": "MAJORITY_TIMEOUT",
  "4": "DETERMINISTIC_VIOLATION",
  "5": "NO_MAJORITY",
};

function consensusResult(tx) {
  return String(tx?.resultName ?? CONSENSUS_RESULTS[String(tx?.result)] ?? "").toUpperCase();
}

function noAgreementError() {
  return new Error("No agreement between validators. Nothing was saved. Try again.");
}

function requireAgreement(tx) {
  if (consensusResult(tx) !== "MAJORITY_AGREE") {
    throw noAgreementError();
  }
}

function waitTimeoutMessage() {
  return "Consensus accepted the verdict, but it has not finalized yet. Look it up again in a minute.";
}

export async function runCheck({
  kind,
  chainId,
  address,
  sourceUrl = "",
  pastedSource = "",
  onStatus = () => {},
}) {
  if (!isContractConfigured()) {
    throw new Error("The contract address is not configured.");
  }
  const client = getWriteClient();

  // Fixed before sending, so a wallet switch during the wait cannot change the key we read back.
  const checker = currentAccount().toLowerCase();
  const clientNonce = crypto.randomUUID();
  const checkId = `${checker}:${clientNonce}`;

  const write =
    kind === "verified"
      ? {
          address: contractAddress(),
          functionName: "check_token",
          args: [chainId, address, clientNonce],
        }
      : {
          address: contractAddress(),
          functionName: "check_token_unverified",
          args: [chainId, address, sourceUrl, pastedSource, clientNonce],
        };

  onStatus("Simulating the check to estimate the fee. This can take a moment.");
  const estimate = await client.estimateTransactionFeesForWrite(write);

  onStatus(
    usingWallet()
      ? "Confirm the transaction in your connected wallet."
      : "Sending from the temporary Studio wallet. No wallet confirmation."
  );
  const hash = await client.writeContract({
    ...write,
    fees: {
      distribution: estimate.distribution,
      messageAllocations: estimate.messageAllocations,
      feeValue: estimate.feeValue,
    },
  });

  onStatus("Waiting for validators. Consensus can take a minute or more.");
  const decided = await client.waitForTransactionReceipt({
    hash,
    waitUntil: "decided",
    retries: READ_RETRIES,
    fullTransaction: true,
  });

  const decidedStatus = transactionStatus(decided);
  if (decidedStatus !== "ACCEPTED" && decidedStatus !== "FINALIZED") {
    throw noAgreementError();
  }
  requireAgreement(decided);

  onStatus("Consensus accepted. Waiting for finalization.");
  let finalTx;
  try {
    finalTx = await client.waitForFinalization({
      hash,
      retries: READ_RETRIES,
      fullTransaction: true,
    });
  } catch (error) {
    if (/Timed out waiting/i.test(String(error?.message))) {
      throw new Error(waitTimeoutMessage());
    }
    throw error;
  }

  requireAgreement(finalTx);
  if (!isSuccessful(finalTx)) {
    throw new Error("The transaction finalized without a result. Nothing was saved. Try again.");
  }

  return await readCheckWithRetry(checkId);
}
