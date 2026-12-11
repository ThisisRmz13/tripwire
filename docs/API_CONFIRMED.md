# API confirmation (Phase 1)

Checked 10 Dec 2026 against docs.genlayer.com, the genlayer-js package on npm (latest 2.2.0), and public Bradbury project docs. Studio example contracts were NOT inspected (no Studio session); anything Studio-specific is marked below. Every claim has a source URL.

> Decision update (10 Dec 2026): Tripwire is deployed on GenLayer Studionet (test network), not Bradbury. The Bradbury notes below are kept as research history. The site uses `studionet`, `https://studio.genlayer.com/api`, and `https://explorer-studio.genlayer.com`.

## Contract API — confirmed

| Need | Confirmed API | Source |
|---|---|---|
| Version header | First line `# { "Depends": "py-genlayer:<hash>" }`. Current docs use `py-genlayer:1jb45aa8ynh2a9c9xn3b7qqh8sm5q93hwfp7jqmwsfhh8jpz09h6`. | First Contract, Snippets pages |
| Import, contract class | `from genlayer import *`; `class Tripwire(gl.Contract):` with typed class-level fields | Storage, First Contract |
| Storage types | `str`, `bytes`, `bool`, `u256`, `i256`, `Address`, `TreeMap[str, V]` (fully instantiated only, calldata maps need `str` keys), `DynArray[T]`. `int` is forbidden; use `u256`/`i256`/`bigint`. | Storage |
| Methods | `@gl.public.write`, `@gl.public.view`, payable: `@gl.public.write.payable` | Storage, Value Transfers, examples |
| Web read | `gl.nondet.web.render(url, mode="text")` returns text; modes `text`, `html`, `screenshot`; optional `wait_after_loaded="5s"`. `gl.nondet.web.get(url)` returns `Response` with `.body` (bytes) and `.status_code`. | Web Access |
| LLM call | `gl.nondet.exec_prompt(prompt)`; `response_format="json"` returns a parsed `dict`. Only valid inside a non-deterministic block. | Calling LLMs, Non-determinism |
| Equivalence | `gl.eq_principle.strict_eq(fn)`, `gl.eq_principle.prompt_comparative(fn, principle)`; custom pair: `gl.vm.run_nondet_unsafe(leader_fn, validator_fn)` where the leader result is `gl.vm.Return` with `.calldata`. | Equivalence Principle |
| Sender | `gl.message.sender_address` is an `Address`; also `origin_address`, `contract_address`, `value`, `chain_id`; `gl.message_raw['datetime']` ISO string, `is_init` bool | Transaction Context |
| Time | `datetime.now(timezone.utc)` and `time.time()` are pinned to the transaction datetime, deterministic across validators. | Transaction Context |
| Errors | `raise gl.vm.UserError("message")`; `gl.advanced.user_error_immediate(...)` | Error Handling |
| Storage in nondet blocks | Not accessible; copy out with `gl.storage.copy_to_memory(...)`. Arguments and locals are fine. | Storage |
| JSON | `import json` and `json.loads` are used inside official examples. | Equivalence Principle example |

## Frontend API — confirmed

| Need | Confirmed API | Source |
|---|---|---|
| Package | `genlayer-js` latest on npm is **2.2.0**; `testnetClarke` needs >= 2.2.0. | registry.npmjs.org/genlayer-js/latest |
| Chain presets | `genlayer-js/chains` exports `localnet`, `studionet`, `studioDevnet`, `testnetAsimov`, `testnetBradbury`, `testnetClarke`. | package `dist/chains/index.d.ts` |
| Client | `createClient({ chain, account })`; browser wallet: `createClient({ chain: testnetBradbury, account: walletAddress, provider: window.ethereum })` then `await client.connect('testnetBradbury')` before signing. | GenLayerJS reference, Writing Data |
| Read (no wallet) | `client.readContract({ address, functionName, args, transactionHashVariant: TransactionHashVariant.LATEST_FINAL })`; `kwargs` instead of `args` allowed. | Reading Data |
| Write (fee-charging network) | `estimateTransactionFeesForWrite(write)` → `writeContract({ ...write, fees: { distribution, feeValue } })` → `waitForFinalization({ hash })` → `isSuccessful(tx)`. | Writing Data, GenLayerJS reference |
| Wait variants | `waitForDecision({ hash })`, `waitForFinalization({ hash })`, `waitForTransactionReceipt({ waitUntil: 'decided' \| 'finalized' })`. | Writing Data |
| Bradbury network | Chain ID `4221`, RPC `https://rpc-bradbury.genlayer.com`, explorer `explorer-bradbury.genlayer.com` (from public Bradbury projects). `testnetBradbury` and `testnetClarke` share 4221 but differ in contract addresses; use the preset object, never a hand-built chain. | shipcheck README, GenLayerJS reference |
| Studio networks | Studionet chain ID `61999`; Studio dev preview `61997`; local `61127`. | Studio docs |

## Corrections to GENLAYER_NOTES.md

1. Header `py-genlayer:test` is not in current docs; docs pin a hash (`py-genlayer:1jb45aa8...`). Use the exact header from a fresh Studio example at deploy time, not the hash from this file.
2. `writeContract({ ..., value: 0n })` is outdated for fee-charging networks: writes need `estimateTransactionFeesForWrite` and a `fees` object.
3. `waitForTransactionReceipt({ hash })` still exists, but its old `status` option is compatibility-only; use `waitForFinalization`/`waitUntil` and check `isSuccessful`, because ACCEPTED/FINALIZED does not prove the contract returned successfully.
4. `prompt_comparative` still exists, but the docs now recommend a custom `run_nondet_unsafe(leader_fn, validator_fn)` for most contracts and warn that leader-output-only checks are not consensus. Decision for Phase 2 below.
5. Add `raise gl.vm.UserError(...)` for input validation; unhandled exceptions become exit(1).
6. Current chain presets are `testnetBradbury` / `studionet`, not a generic `testnet`.

## Not confirmed — verify in Studio (Phase 3)

1. Exact `Depends` header hash accepted by Studio at deploy time.
2. Whether `gl.nondet.web.get` can fetch `raw.githubusercontent.com` and Sourcify raw files from inside GenVM (status code + body size).
3. `exec_prompt(..., response_format="json")` behavior on malformed output: dict or raise. Plan assumes defensive parse with fallback label.
4. Latency and fee of a 12,000-character prompt (two validators re-running it) on Bradbury.
5. Whether `prompt_comparative` with "score may differ by up to 15" is stable across 3 runs per sample, or whether field matching (`verdict` equal, `score` +/-15) via `run_nondet_unsafe` gives steadier verdicts.
6. Input validation limits: address 42-char check, 20-char chain label, at least one of url/pasted source.

## Open questions for the user

1. **Network:** deploy to Bradbury (4221) or Studionet (61999)? Recommendation: Bradbury, because the Builders Explorer lists Bradbury deployments and the hackathon ran there. It requires testnet GEN in thisisrmz13's wallet for write fees (free from a faucet).
2. **Repo:** confirm the GitHub owner/name for the public repo (`tripwire`).
3. **Wallet:** which browser wallet (MetaMask?) and does it already hold Bradbury GEN?
4. **Source URLs:** accept raw GitHub and Sourcify file links only, or any https URL that returns text? (Plan says any raw source link; pasted-source fallback exists.)
