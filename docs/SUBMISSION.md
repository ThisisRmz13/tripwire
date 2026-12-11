# Tripwire: submission fields

Name: Tripwire
Tagline: Consensus check for honeypot and rug patterns in token source code
Category tag: DeFi
Hashtags: #HONEYPOT DETECTION, #RUG SIGNALS

Description:
Tripwire checks EVM token source for honeypot and rug patterns. The verified panel takes a chain and token address, fetches the verified source from Sourcify automatically, and sends it to GenLayer validators for an AI review. The unverified panel takes a pasted source or an https source link separately. Validators agree on SAFE, SUSPICIOUS, HONEYPOT or UNREADABLE, with short reasons, and the verdict is stored on chain. It is an automated signal, not an audit.

How to try it:
1. Open the live site.
2. Verified panel: pick a chain, paste the token address, and press "Check verified source". The source is fetched from Sourcify; there is no source URL to paste.
3. Unverified panel: paste source code or an https source link, then press "Check unverified source". This result stays separate and never replaces a verified check.
4. Pressing Check needs no wallet or extension: the site signs with a temporary browser account.
5. Wait for consensus, then read the verdict and reasons. Use the lookup or the recent feed to see saved checks.

Live site URL: (fill)
GitHub URL: https://github.com/thisisrmz13/tripwire
Contract address: `0x601F3945F87b0e3d729A0db48E9b6e881b318023`
Deploy network: GenLayer Studionet (test network), chain ID 61999
Explorer: https://explorer-studio.genlayer.com/address/0x601F3945F87b0e3d729A0db48E9b6e881b318023
