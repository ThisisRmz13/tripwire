import { CHAINS, EXPLORER_URL, NETWORK_LABEL, REPO_URL } from "./config.js";
import {
  connectWallet,
  contractAddress,
  contractAddressIsSet,
  currentAccount,
  isAddressValid,
  isContractConfigured,
  readHistory,
  readRecent,
  readUnverifiedLatest,
  runCheck,
  useTemporaryAccount,
  useWalletAccount,
  usingWallet,
} from "./contract.js";

const DAI_SAMPLE = {
  chainId: 1,
  address: "0x6B175474E89094C44Da98b954EedeAC495271d0F",
};

const BLACKLIST_SAMPLE = {
  chainId: 1,
  address: "0x2222222222222222222222222222222222222222",
  source: `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

contract RugToken {
    string public name = "Rug Token";
    string public symbol = "RUG";
    uint8 public decimals = 18;
    uint256 public totalSupply;
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;
    mapping(address => bool) public blacklist;

    address public owner;
    address public taxWallet;
    uint256 public taxPercent = 99;

    event Transfer(address indexed from, address indexed to, uint256 value);
    event Approval(address indexed owner, address indexed spender, uint256 value);

    modifier onlyOwner() {
        require(msg.sender == owner, "not owner");
        _;
    }

    constructor(uint256 supply) {
        owner = msg.sender;
        taxWallet = msg.sender;
        totalSupply = supply;
        balanceOf[msg.sender] = supply;
        emit Transfer(address(0), msg.sender, supply);
    }

    function setBlacklist(address who, bool blocked) external onlyOwner {
        blacklist[who] = blocked;
    }

    function setTaxPercent(uint256 value) external onlyOwner {
        require(value <= 99, "tax too high");
        taxPercent = value;
    }

    function transfer(address to, uint256 value) external returns (bool) {
        require(!blacklist[msg.sender] && !blacklist[to], "blocked");
        uint256 tax = value * taxPercent / 100;
        balanceOf[msg.sender] -= value;
        balanceOf[taxWallet] += tax;
        balanceOf[to] += value - tax;
        emit Transfer(msg.sender, to, value);
        return true;
    }

    function approve(address spender, uint256 value) external returns (bool) {
        allowance[msg.sender][spender] = value;
        emit Approval(msg.sender, spender, value);
        return true;
    }

    function transferFrom(address from, address to, uint256 value) external returns (bool) {
        require(!blacklist[from] && !blacklist[to], "blocked");
        require(balanceOf[from] >= value, "balance");
        require(allowance[from][msg.sender] >= value, "allowance");
        allowance[from][msg.sender] -= value;
        uint256 tax = value * taxPercent / 100;
        balanceOf[from] -= value;
        balanceOf[taxWallet] += tax;
        balanceOf[to] += value - tax;
        emit Transfer(from, to, value);
        return true;
    }
}
`,
};

const dom = {
  walletLabel: document.getElementById("wallet-label"),
  walletStatus: document.getElementById("wallet-status"),
  walletToggle: document.getElementById("wallet-toggle"),
  walletNote: document.getElementById("wallet-note"),
  deployNotice: document.getElementById("deploy-notice"),
  deployTitle: document.getElementById("deploy-title"),
  deployCopy: document.getElementById("deploy-copy"),
  refreshRecent: document.getElementById("refresh-recent"),
  recentStatus: document.getElementById("recent-status"),
  recentList: document.getElementById("recent-list"),
  lookupForm: document.getElementById("form-lookup"),
  lookupChain: document.getElementById("chain-lookup"),
  lookupAddress: document.getElementById("address-lookup"),
  lookupSubmit: document.getElementById("submit-lookup"),
  lookupStatus: document.getElementById("status-lookup"),
  lookupResults: document.getElementById("lookup-results"),
  repoLink: document.getElementById("repo-link"),
  contractLink: document.getElementById("contract-link"),
  contractMissing: document.getElementById("contract-missing"),
  sampleDai: document.getElementById("sample-dai"),
  sampleBlacklist: document.getElementById("sample-blacklist"),
};

const verifiedUI = {
  kind: "verified",
  form: document.getElementById("form-verified"),
  chain: document.getElementById("chain-verified"),
  address: document.getElementById("address-verified"),
  submit: document.getElementById("submit-verified"),
  status: document.getElementById("status-verified"),
  result: document.getElementById("result-verified"),
};

const unverifiedUI = {
  kind: "unverified",
  form: document.getElementById("form-unverified"),
  chain: document.getElementById("chain-unverified"),
  address: document.getElementById("address-unverified"),
  url: document.getElementById("url-unverified"),
  source: document.getElementById("source-unverified"),
  submit: document.getElementById("submit-unverified"),
  status: document.getElementById("status-unverified"),
  result: document.getElementById("result-unverified"),
};

const VERDICTS = new Set(["SAFE", "SUSPICIOUS", "HONEYPOT", "UNREADABLE"]);

let checkInFlight = false;
let lookupInFlight = false;
let recentLoading = false;
let walletEventsBound = false;

function el(tag, className = "", text = "") {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function setStatus(node, message, tone = "") {
  node.textContent = message || "";
  if (tone) {
    node.dataset.tone = tone;
  } else {
    delete node.dataset.tone;
  }
  node.hidden = !message;
}

function emptyState(text) {
  return el("p", "empty", text);
}

function emptyListItem(text) {
  return el("li", "empty", text);
}

function setFormDisabled(form, disabled) {
  for (const element of form.elements) {
    element.disabled = disabled;
  }
}

function chainLabel(chainId) {
  const chain = CHAINS.find((item) => item.id === chainId);
  if (chain) return `${chain.label} (${chain.id})`;
  return Number.isFinite(chainId) ? `Chain ${chainId}` : "Chain not stored";
}

function formatTime(value) {
  const date = new Date(value);
  if (!value || Number.isNaN(date.getTime())) return "Time not recorded";
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "UTC",
  }).format(date) + " UTC";
}

function httpsUrl(value) {
  if (!value) return "";
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url.href : "";
  } catch {
    return "";
  }
}

function externalLink(href, text) {
  const link = el("a", "inline-link", text);
  link.href = href;
  link.target = "_blank";
  link.rel = "noreferrer noopener";
  return link;
}

function normalizeRecord(raw) {
  const record = raw && typeof raw === "object" ? raw : {};
  const label = typeof record.verdict === "string" ? record.verdict.toUpperCase() : "";
  const verdict = VERDICTS.has(label) ? label : "UNREADABLE";
  const numericScore = Number(record.score);
  const score = Number.isFinite(numericScore)
    ? Math.max(0, Math.min(100, Math.trunc(numericScore)))
    : 0;
  const reasons = Array.isArray(record.reasons)
    ? record.reasons
        .filter((reason) => typeof reason === "string" && reason.trim() !== "")
        .slice(0, 5)
    : [];
  return {
    verdict,
    score,
    reasons,
    verified: record.verified === true,
    truncated: record.truncated === true,
    proxy: record.proxy === true,
    match: typeof record.match === "string" ? record.match : "",
    source: typeof record.source === "string" ? record.source : "",
    sourceUrl: typeof record.source_url === "string" ? record.source_url : "",
    checker: typeof record.checker === "string" ? record.checker : "",
    chainId: Number(record.chain_id),
    address: typeof record.address === "string" ? record.address : "",
    timestamp: typeof record.timestamp === "string" ? record.timestamp : "",
  };
}

function provenanceTag(verified) {
  return el(
    "span",
    verified ? "tag tag-verified" : "tag tag-unverified",
    verified ? "VERIFIED" : "UNVERIFIED"
  );
}

function appendFlag(list, label, value) {
  const wrap = document.createElement("div");
  wrap.append(el("dt", "", label));
  wrap.append(el("dd", "", value ? "Yes" : "No"));
  list.append(wrap);
}

function recordCard(record) {
  const card = el("article", "verdict-card");
  card.dataset.verdict = record.verdict;
  card.tabIndex = -1;

  const eyebrow = el("p", "eyebrow");
  eyebrow.append(el("span", "eyebrow-label", "Verdict"));
  eyebrow.append(provenanceTag(record.verified));
  card.append(eyebrow);

  const line = el("div", "verdict-line");
  line.append(el("h3", "verdict-word", record.verdict));
  const score = el("p", "verdict-score");
  score.append(el("strong", "", String(record.score)));
  score.append(el("span", "", "/100"));
  line.append(score);
  card.append(line);

  card.append(
    el(
      "p",
      "score-note",
      record.verdict === "UNREADABLE"
        ? "No readable source, so the score is 0."
        : "Higher means more risk signals."
    )
  );

  const reasons = el("ul", "reasons");
  if (record.reasons.length) {
    for (const reason of record.reasons) reasons.append(el("li", "", reason));
  } else {
    reasons.append(el("li", "", "No reasons stored."));
  }
  card.append(reasons);

  const flags = el("dl", "flags");
  appendFlag(flags, "Verified source", record.verified);
  appendFlag(flags, "Source truncated", record.truncated);
  appendFlag(flags, "Proxy contract", record.proxy);
  card.append(flags);

  const chainLine = el("p", "meta-line");
  chainLine.append(el("span", "", chainLabel(record.chainId)));
  chainLine.append(el("span", "meta-sep", " · "));
  chainLine.append(el("span", "mono", record.address || "Address not stored"));
  card.append(chainLine);

  const checkerLine = el("p", "meta-line");
  checkerLine.append(el("span", "", "Checker "));
  checkerLine.append(el("span", "mono", record.checker || "unknown"));
  checkerLine.append(el("span", "meta-sep", " · "));
  checkerLine.append(el("span", "", formatTime(record.timestamp)));
  card.append(checkerLine);

  const sourceLine = el("p", "meta-line");
  const href = httpsUrl(record.sourceUrl);
  if (record.source === "sourcify") {
    sourceLine.append(el("span", "", record.verified ? "Source: Sourcify, verified " : "Source: Sourcify "));
    if (href) sourceLine.append(externalLink(href, "Sourcify record"));
  } else if (record.source === "url") {
    sourceLine.append(el("span", "", "Source: submitted link "));
    if (href) sourceLine.append(externalLink(href, "open source"));
  } else if (record.source === "pasted") {
    sourceLine.append(el("span", "", "Source: pasted text"));
  } else if (href) {
    sourceLine.append(externalLink(href, "Source record"));
  }
  if (record.match) {
    sourceLine.append(el("span", "meta-sep", " · "));
    sourceLine.append(
      el("span", "", `Sourcify match: ${record.match.replace(/_/g, " ")}`)
    );
  }
  if (sourceLine.childNodes.length) card.append(sourceLine);

  card.append(
    el(
      "p",
      "disclaimer",
      "Automated signal from AI consensus. Not financial advice, not an audit."
    )
  );
  return card;
}

function verdictChip(verdict) {
  const chip = el("span", "verdict-chip", verdict);
  chip.dataset.verdict = verdict;
  return chip;
}

function historyList(records) {
  const list = el("ul", "history-list");
  for (const record of records) {
    const item = el("li", "history-item");
    const top = el("div", "history-top");
    top.append(verdictChip(record.verdict));
    top.append(el("span", "history-score", `${record.score}/100`));
    top.append(el("span", "history-date", formatTime(record.timestamp)));
    item.append(top);

    const notes = [];
    if (!record.verified) notes.push("unverified");
    if (record.truncated) notes.push("truncated source");
    if (record.proxy) notes.push("proxy");
    if (notes.length) item.append(el("p", "history-flags", notes.join(", ")));
    list.append(item);
  }
  return list;
}

function feedItem(record) {
  const item = el("li", "feed-row");
  const top = el("div", "feed-top");
  top.append(verdictChip(record.verdict));
  top.append(el("span", "feed-score", `${record.score}/100`));
  top.append(el("span", "feed-date", formatTime(record.timestamp)));
  item.append(top);

  item.append(el("p", "feed-addr mono", record.address || "Address not stored"));

  const meta = el("p", "feed-meta");
  meta.append(el("span", "", chainLabel(record.chainId)));
  meta.append(el("span", "", record.verified ? " · verified" : " · unverified"));
  if (record.truncated) meta.append(el("span", "", " · truncated"));
  if (record.proxy) meta.append(el("span", "", " · proxy"));
  item.append(meta);
  return item;
}

function describeError(error) {
  const raw = error?.shortMessage || error?.message || String(error);
  const message = String(raw).replace(/^Error:\s*/i, "").trim() || "Something went wrong. Try again.";

  if (/no agreement|UNDETERMINED/i.test(message)) {
    return "No agreement between validators. Nothing was saved. Try again.";
  }
  if (/insufficient funds|insufficient balance|balance too low/i.test(message)) {
    return "The write account could not pay the network fee. Reload the page for a fresh Studio wallet and try again.";
  }
  if (/Failed to fetch|NetworkError|fetch failed|load failed/i.test(message)) {
    return `Could not reach ${NETWORK_LABEL}. Check your connection and try again.`;
  }
  if (/Unsupported chain_id/i.test(message)) {
    return "That chain is not in the contract's allowlist.";
  }
  if (/EVM address/i.test(message)) {
    return "Enter a valid EVM address: 0x plus 40 hex characters.";
  }
  if (/Provide source_url or pasted_source/i.test(message)) {
    return "Add a source link or paste the source code.";
  }
  if (/must start with https/i.test(message)) {
    return "The source link must start with https://.";
  }
  if (/300 characters/i.test(message)) {
    return "The source link must be 300 characters or fewer.";
  }
  if (/Timed out waiting/i.test(message)) {
    return "The check is taking longer than the wait limit. Open the explorer to see whether it finished, then use the lookup.";
  }
  if (/reverted/i.test(message)) {
    return `The contract rejected the call. ${message.slice(0, 240)}`;
  }
  return message.length > 300 ? `${message.slice(0, 300)}...` : message;
}

function fillChainSelects() {
  for (const select of [verifiedUI.chain, unverifiedUI.chain, dom.lookupChain]) {
    for (const chain of CHAINS) {
      const option = document.createElement("option");
      option.value = String(chain.id);
      option.textContent = chain.label;
      select.append(option);
    }
  }
}

function showAccount() {
  const wallet = usingWallet();
  dom.walletLabel.textContent = wallet ? "Your wallet connected" : "Studio wallet connected";
  dom.walletToggle.textContent = wallet ? "Use Studio wallet" : "Use your wallet";
  setStatus(dom.walletStatus, currentAccount(), "");
}

function walletErrorMessage(error) {
  const code = error?.code ?? error?.cause?.code;
  const message = String(error?.message || error);
  if (code === 4001 || /rejected|denied|cancel/i.test(message)) {
    return "Wallet connection cancelled. Still using the Studio wallet.";
  }
  if (/No browser wallet|not installed/i.test(message)) {
    return "No browser wallet found. Still using the Studio wallet.";
  }
  return `Could not connect the wallet. ${message} Still using the Studio wallet.`.slice(0, 240);
}

async function toggleWallet() {
  if (usingWallet()) {
    useTemporaryAccount();
    showAccount();
    setStatus(dom.walletNote, "Back on the Studio wallet.", "");
    return;
  }

  dom.walletToggle.disabled = true;
  dom.walletToggle.textContent = "Connecting...";
  setStatus(dom.walletNote, "", "");

  try {
    await connectWallet();
    bindWalletEvents();
    showAccount();
    setStatus(
      dom.walletNote,
      "Wallet connected. Checks ask for confirmation in the wallet.",
      "success"
    );
  } catch (error) {
    showAccount();
    setStatus(dom.walletNote, walletErrorMessage(error), "warning");
  } finally {
    dom.walletToggle.disabled = false;
  }
}

function bindWalletToggle() {
  dom.walletToggle.addEventListener("click", toggleWallet);
}

function bindWalletEvents() {
  const provider = window.ethereum;
  if (!provider || typeof provider.on !== "function" || walletEventsBound) return;
  walletEventsBound = true;

  provider.on("accountsChanged", (accounts) => {
    if (!usingWallet()) return;
    const next = Array.isArray(accounts) ? String(accounts[0] || "") : "";
    if (isAddressValid(next)) {
      useWalletAccount(next);
      showAccount();
      setStatus(dom.walletNote, "Wallet account changed.", "");
    } else {
      useTemporaryAccount();
      showAccount();
      setStatus(dom.walletNote, "Wallet disconnected. Back on the Studio wallet.", "");
    }
  });
}

function clearResult(node) {
  node.replaceChildren();
}

async function runCheckFlow(kind) {
  if (checkInFlight) return;
  const ui = kind === "verified" ? verifiedUI : unverifiedUI;
  const chainId = Number(ui.chain.value);
  const address = ui.address.value.trim();
  const url = kind === "unverified" ? ui.url.value.trim() : "";
  const pasted = kind === "unverified" ? ui.source.value : "";

  clearResult(ui.result);

  if (!isAddressValid(address)) {
    setStatus(ui.status, "Enter a valid EVM address: 0x plus 40 hex characters.", "error");
    ui.address.focus();
    return;
  }

  if (kind === "unverified") {
    if (!url && !pasted.trim()) {
      setStatus(ui.status, "Add a source link or paste the source code.", "error");
      ui.url.focus();
      return;
    }
    if (url && !url.startsWith("https://")) {
      setStatus(ui.status, "The source link must start with https://.", "error");
      ui.url.focus();
      return;
    }
    if (url.length > 300) {
      setStatus(ui.status, "The source link must be 300 characters or fewer.", "error");
      ui.url.focus();
      return;
    }
  }

  checkInFlight = true;
  const submitLabel = ui.submit.textContent;
  ui.submit.textContent = "Checking...";
  setFormDisabled(verifiedUI.form, true);
  setFormDisabled(unverifiedUI.form, true);

  try {
    const record = await runCheck({
      kind,
      chainId,
      address,
      sourceUrl: url,
      pastedSource: pasted,
      onStatus: (message) => setStatus(ui.status, message, "loading"),
    });
    const normalized = normalizeRecord(record);
    ui.result.replaceChildren(recordCard(normalized));
    setStatus(
      ui.status,
      `Saved as ${normalized.verified ? "a verified check" : "an unverified check"}. The verdict is below.`,
      "success"
    );
    ui.result.focus();
    loadRecent();
  } catch (error) {
    setStatus(ui.status, describeError(error), "error");
  } finally {
    checkInFlight = false;
    ui.submit.textContent = submitLabel;
    const disabled = !isContractConfigured();
    setFormDisabled(verifiedUI.form, disabled);
    setFormDisabled(unverifiedUI.form, disabled);
  }
}

function bindCheckForms() {
  verifiedUI.form.addEventListener("submit", (event) => {
    event.preventDefault();
    runCheckFlow("verified");
  });
  unverifiedUI.form.addEventListener("submit", (event) => {
    event.preventDefault();
    runCheckFlow("unverified");
  });
}

function bindSamples() {
  dom.sampleDai.addEventListener("click", () => {
    verifiedUI.chain.value = String(DAI_SAMPLE.chainId);
    verifiedUI.address.value = DAI_SAMPLE.address;
    setStatus(
      verifiedUI.status,
      "DAI sample loaded. Press Check verified source.",
      ""
    );
    verifiedUI.submit.focus();
  });

  dom.sampleBlacklist.addEventListener("click", () => {
    unverifiedUI.chain.value = String(BLACKLIST_SAMPLE.chainId);
    unverifiedUI.address.value = BLACKLIST_SAMPLE.address;
    unverifiedUI.url.value = "";
    unverifiedUI.source.value = BLACKLIST_SAMPLE.source;
    setStatus(
      unverifiedUI.status,
      "Blacklist sample loaded. Press Check unverified source.",
      ""
    );
    unverifiedUI.submit.focus();
  });
}

function renderLookup(history, unverifiedRaw) {
  const historyRecords = history.map(normalizeRecord);
  const unverified = unverifiedRaw ? normalizeRecord(unverifiedRaw) : null;

  if (!historyRecords.length && !unverified) {
    dom.lookupResults.replaceChildren(
      emptyState("No verified or unverified check is stored for this chain and address.")
    );
    return;
  }

  const fragment = document.createDocumentFragment();

  if (historyRecords.length) {
    fragment.append(el("h3", "result-heading", "Latest verified check"));
    fragment.append(recordCard(historyRecords[0]));

    if (historyRecords.length > 1) {
      fragment.append(
        el("h3", "result-heading", `Earlier verified checks (${historyRecords.length - 1})`)
      );
      fragment.append(historyList(historyRecords.slice(1)));
    }
  }

  if (unverified) {
    fragment.append(el("h3", "result-heading", "Unverified latest"));
    fragment.append(recordCard(unverified));
  }

  dom.lookupResults.replaceChildren(fragment);
}

async function runLookup(event) {
  event.preventDefault();
  if (lookupInFlight) return;

  const chainId = Number(dom.lookupChain.value);
  const address = dom.lookupAddress.value.trim();

  if (!isAddressValid(address)) {
    setStatus(
      dom.lookupStatus,
      "Enter a valid EVM address: 0x plus 40 hex characters.",
      "error"
    );
    dom.lookupAddress.focus();
    return;
  }

  lookupInFlight = true;
  const label = dom.lookupSubmit.textContent;
  dom.lookupSubmit.textContent = "Reading...";
  dom.lookupSubmit.disabled = true;
  dom.lookupResults.replaceChildren();
  setStatus(dom.lookupStatus, "Reading saved checks...", "loading");

  try {
    const [history, unverified] = await Promise.all([
      readHistory(chainId, address),
      readUnverifiedLatest(chainId, address),
    ]);
    renderLookup(history, unverified);
    setStatus(dom.lookupStatus, "", "");
  } catch (error) {
    setStatus(dom.lookupStatus, describeError(error), "error");
    dom.lookupResults.replaceChildren(
      emptyState("The saved checks could not be read. Try again.")
    );
  } finally {
    lookupInFlight = false;
    dom.lookupSubmit.textContent = label;
    dom.lookupSubmit.disabled = !isContractConfigured();
  }
}

function bindLookup() {
  dom.lookupForm.addEventListener("submit", runLookup);
}

async function loadRecent() {
  if (!isContractConfigured() || recentLoading) return;

  recentLoading = true;
  dom.refreshRecent.disabled = true;
  const label = dom.refreshRecent.textContent;
  dom.refreshRecent.textContent = "Refreshing...";
  dom.recentList.replaceChildren();
  setStatus(dom.recentStatus, `Reading recent checks from ${NETWORK_LABEL}...`, "loading");

  try {
    const records = await readRecent();
    setStatus(dom.recentStatus, "", "");
    if (!records.length) {
      dom.recentList.append(
        emptyListItem("No checks saved yet. The first accepted result shows up here.")
      );
    } else {
      dom.recentList.append(...records.map((raw) => feedItem(normalizeRecord(raw))));
    }
  } catch (error) {
    setStatus(dom.recentStatus, `Could not read recent checks. ${describeError(error)}`, "error");
    dom.recentList.replaceChildren();
  } finally {
    recentLoading = false;
    dom.refreshRecent.textContent = label;
    dom.refreshRecent.disabled = !isContractConfigured();
  }
}

function bindRecent() {
  dom.refreshRecent.addEventListener("click", loadRecent);
}

function applyContractState() {
  const configured = isContractConfigured();
  dom.deployNotice.hidden = configured;
  dom.refreshRecent.disabled = !configured;
  setFormDisabled(verifiedUI.form, !configured);
  setFormDisabled(unverifiedUI.form, !configured);
  setFormDisabled(dom.lookupForm, !configured);

  if (configured) {
    dom.contractLink.href = `${EXPLORER_URL}/address/${contractAddress()}`;
    dom.contractLink.hidden = false;
    dom.contractMissing.hidden = true;
  } else {
    dom.contractLink.hidden = true;
    dom.contractMissing.hidden = false;
    dom.contractMissing.textContent = contractAddressIsSet()
      ? "Contract address is invalid."
      : "Contract not deployed yet.";
  }

  if (configured) return;

  if (contractAddressIsSet()) {
    dom.deployTitle.textContent = "Contract address is invalid";
    dom.deployCopy.textContent =
      "CONTRACT_ADDRESS in site/src/config.js is not a valid EVM address. Fix it and reload. Checks, lookups, and the feed stay off until then.";
  }
  setStatus(dom.recentStatus, "The feed starts after the contract is deployed.", "");
  dom.recentList.replaceChildren();
  dom.lookupResults.replaceChildren(
    emptyState("Lookups are off until the contract address is set.")
  );
}

function init() {
  fillChainSelects();
  dom.repoLink.href = REPO_URL;
  showAccount();
  bindWalletToggle();
  bindWalletEvents();
  bindCheckForms();
  bindSamples();
  bindLookup();
  bindRecent();
  applyContractState();

  if (isContractConfigured()) {
    loadRecent();
  }
}

init();
