import { studionet } from "genlayer-js/chains";

// Deployed from Studio on 14 Dec 2026 (tx 0x78988073000f5acd54eb07c0f7da45228bbd9b033944dfe9c7d005e5aed54c01).
export const CONTRACT_ADDRESS = "0x73a47F013132CdD4746132fA88f5836EDE285C58";

export const NETWORK = studionet;
export const NETWORK_LABEL = "GenLayer Studionet (test network)";
export const EXPLORER_URL = "https://explorer-studio.genlayer.com";

export const REPO_URL = "https://github.com/ThisisRmz13/tripwire";

// Numeric chain ids accepted by the contract.
export const CHAINS = [
  { id: 1, label: "Ethereum" },
  { id: 10, label: "Optimism" },
  { id: 56, label: "BNB Chain" },
  { id: 137, label: "Polygon" },
  { id: 8453, label: "Base" },
  { id: 42161, label: "Arbitrum One" },
  { id: 11155111, label: "Sepolia" },
];
