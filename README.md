# Tripwire (account: thisisrmz13)

AI consensus check for honeypot and rug patterns in EVM token source code. Point Tripwire at a token address and it fetches the verified source from Sourcify, or submit an https source link or pasted source as UNVERIFIED. GenLayer validators read the code with an LLM and agree on SAFE, SUSPICIOUS, HONEYPOT or UNREADABLE, with short reasons. The verdict is stored on chain.

![Tripwire web app](docs/Website.png)

## Live config

- Network: GenLayer Studionet (test network), chain ID 61999, RPC `https://studio.genlayer.com/api`
- Live: https://tripwire-77g.pages.dev/
- Contract: `0x601F3945F87b0e3d729A0db48E9b6e881b318023`, deployed 10 Dec 2026
- Explorer: https://explorer-studio.genlayer.com/address/0x601F3945F87b0e3d729A0db48E9b6e881b318023
- Repo: https://github.com/ThisisRmz13/tripwire
- Site: `site/` (static Vite build)

Reads need no wallet. Checks are writes. By default the site creates the temporary Studio wallet, a genlayer-js account in browser memory, signs locally, and sends the transaction to the Studionet RPC. The header also offers "Use your wallet": it requests a browser account, creates the write client with `window.ethereum`, and calls `client.connect("studionet")`, so each write needs a confirmation in the wallet. "Use Studio wallet" switches back. No private key is written to the repo, localStorage, or sessionStorage; a reload creates a fresh Studio wallet, so older temporary accounts are simply abandoned.

## Run locally

```
cd site
npm install
npm run dev
```

Build for hosting:

```
npm run build
```

Output goes to `site/dist/`. Set `CONTRACT_ADDRESS` in `site/src/config.js` when the contract moves.

## Files

- `PLAN.md`: full plan and contract spec
- `GENLAYER_NOTES.md`: API notes and consensus rules
- `contract/`: the Python Intelligent Contract and offline checks
- `site/`: the static site
- `docs/`: submission text, demo script, confirmed API notes

## Limits

A SAFE verdict means the checklist did not match the visible source. It is not an audit, not financial advice, and not a guarantee that a token is safe.
