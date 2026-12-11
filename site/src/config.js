import { studionet } from "genlayer-js/chains";

// Deployed from Studio on 10 Dec 2026.
export const CONTRACT_ADDRESS = "0x601F3945F87b0e3d729A0db48E9b6e881b318023";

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
