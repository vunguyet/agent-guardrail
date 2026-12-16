# DoraHacks Submission Draft — Stellar Hacks: Full Orbit

Deadline: 2026-12-29 20:00 UTC (2026-12-30 03:00 +07). Pool $10,000 XLM,
top 10. Judging: working product 30 / innovation 25 / market fit 25 /
code quality 20. Registered DoraHacks @vunguyet.

## Project name

Agent Guardrail

## Tagline

On-chain spending limits for AI agents on Stellar — daily cap, per-provider
cap, provider allowlist. Over-limit attempts transfer nothing and leave a
verifiable `blocked` event.

## Links

- Codebase: https://github.com/vunguyet/agent-guardrail
- Live demo: https://vunguyet.github.io/agent-guardrail/
- Contract (Stellar testnet):
  https://stellar.expert/explorer/testnet/contract/CAPNT7V4T24DYHVXPKNFDMVD7AGGDVAHJNXCMGCF3CO55NMHMMKK7L2F
- Demo video: `<YOUTUBE_URL>` *(record script below, upload public)*
- X post (optional): `<X_POST_URL>`

## Description

### Problem

Companies are giving AI agents real budgets — paying for data, API credits,
compute. Hand the agent a funded wallet and a prompt-injected or buggy agent
can drain it in one transaction. Gate payments in a backend and the cap is
one server's promise: providers and auditors cannot verify it, and blocked
attempts vanish into private logs. Classic Stellar multisig cannot express
daily or per-provider caps, and owner co-signing every payment defeats
autonomy.

### Solution

Agent Guardrail is a Soroban treasury primitive. The owner funds it (SAC
token — native XLM on testnet, USDC SAC mainnet path) and sets policy once:
agent signer, daily cap, per-provider daily cap, provider allowlist, pause.
The agent pays via `pay(provider, amount, memo)` with an x402/MPP memo tag.
The contract enforces paused → allowlist → daily cap → provider cap, then
transfers and emits `paid`. Any violation transfers 0, emits `blocked` with
a machine-readable reason, increments the blocked counter, returns `false`.
Owners see exactly what the agent *tried* to spend; providers can verify why
a payment did not arrive.

### What is live (Stellar testnet, 2026-12-16)

- Contract `CAPNT7V4T24DYHVXPKNFDMVD7AGGDVAHJNXCMGCF3CO55NMHMMKK7L2F`,
  daily cap 100 XLM, provider cap 60 XLM, funded 200 XLM.
- Agent paid 40 XLM (`93ffe2a1…`), overspend 30 XLM blocked (`f76fa202…`).
- Autonomous demo agent paid 10 XLM (`f558a273…`), overspend 25 XLM
  blocked (`f4f0aa3f…`). Totals: 2 payments, 2 blocked.
- Dashboard reads live state via Soroban RPC (gauges, counts, balance),
  owner/agent/provider views, demo mode without wallet, Freighter connect.
- 8 Soroban unit tests: caps, allowlist, pause, blocked-no-transfer.

### Tech stack

Rust + soroban-sdk 30, Stellar testnet (Soroban RPC), SAC token,
React + Vite + TypeScript, @stellar/stellar-sdk, Freighter API, Node.js
demo agent, GitHub Pages.

### Honest limitations

Single agent/token per treasury, UTC-day caps, blocked attempts cost the
agent a tx fee (audit log by design), x402/MPP is memo tagging only (no
facilitator/server integration yet), frontend pay is a policy mirror check
(Freighter connect wired, browser signing next), testnet only, unaudited.

## Video script (2–3 minutes)

1. **0:00–0:25 — Problem.** "AI agents are getting real budgets. A funded
   wallet can be drained by one bad prompt; a backend cap is just a
   promise. Agent Guardrail puts the cap in the contract." Show dashboard
   gauges.
2. **0:25–0:55 — Policy.** Owner view: daily cap 100, provider cap 60,
   allowlist, pause. "Set once, enforced on-chain, withdraw anytime."
3. **0:55–1:35 — Agent pays.** Run `node scripts/demo-agent.mjs` live (or
   agent console): pays 10 XLM inside policy, tx hash, gauge moves.
4. **1:35–2:10 — Overspend blocked.** Agent attempts over-cap payment:
   returns false, 0 transferred, `blocked` event + counter increments.
   Show tx on stellar.expert. "No silent failure — the attempt itself is
   the audit log."
5. **2:10–2:40 — Provider + architecture.** Provider view received total;
   diagram owner/agent/provider; x402/MPP memo tagging; USDC mainnet path.
6. **2:40–3:00 — Close.** Contract ID, demo URL, repo. "Caps any agent
   framework can call, on Stellar today."

## Submission checklist

- [x] Public GitHub repo + README + MIT license
- [x] Contract deployed testnet, ID + tx hashes in README
- [x] Live demo URL + demo mode
- [ ] Video recorded + YouTube public, fill `<YOUTUBE_URL>`
- [ ] DoraHacks project form: name/tagline/description/links above
- [ ] Verify official rules: Vietnam residency, team size, IP/license
- [ ] Winner prep: Didit ID+selfie, W-8BEN within 14 days if placed
