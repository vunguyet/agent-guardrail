# Agent Guardrail

A Soroban treasury that lets an AI agent spend inside owner-set limits on
Stellar: a **daily cap**, a **per-provider daily cap**, and a **provider
allowlist**. Over-limit or non-allowlisted payment attempts transfer nothing,
emit a verifiable `blocked` event with the reason, and return `false`.

Built for **Stellar Hacks: Full Orbit** (agent payments: x402 / MPP memo
tagging supported via the `memo` argument).

- **Live demo:** https://vunguyet.github.io/agent-guardrail/
- **Contract (testnet):** [`CAPNT7V4T24DYHVXPKNFDMVD7AGGDVAHJNXCMGCF3CO55NMHMMKK7L2F`](https://stellar.expert/explorer/testnet/contract/CAPNT7V4T24DYHVXPKNFDMVD7AGGDVAHJNXCMGCF3CO55NMHMMKK7L2F)

## Problem

Companies are giving AI agents real budgets — data, API credits, compute.
Hand the agent a funded wallet and a prompt-injected or buggy agent can
drain it in one transaction. Gate payments in a backend and the cap is one
server's promise: providers and auditors cannot verify it, and blocked
attempts vanish into private logs. Classic Stellar multisig/thresholds
cannot express daily or per-provider caps, and owner co-signing every
payment defeats autonomy.

## Solution

## How it works

- Owner funds the contract with a SAC token (native XLM SAC on testnet;
  USDC SAC is the mainnet path) and sets policy: agent signer, caps,
  allowlist, pause.
- Agent calls `pay(provider, amount, memo)`. The contract checks paused,
  allowlist, daily cap, per-provider cap, then transfers.
- Views: `spent_today`, `remaining_today`, `spent_with(provider)`,
  `is_allowed`, `counts` (payments, blocked), `balance`, `config`.
- Owner can update caps/agent/allowlist, pause, and withdraw anytime.

Classic multisig/thresholds cannot express daily or per-provider caps;
this contract is the policy layer any agent framework can call, with a
blocked-attempt audit log as a first-class feature.

## Live on Stellar testnet (2026-12-16)

- Contract: `CAPNT7V4T24DYHVXPKNFDMVD7AGGDVAHJNXCMGCF3CO55NMHMMKK7L2F`
- Token (native XLM SAC): `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC`
- Deploy tx: `71a1635be306a7ae618ad7f99755d9501a10da30765acfaf233e0d08d192ea41`
- Init (daily cap 100 XLM, provider cap 60 XLM): `e896cd25751dbd231eb0b7fadd02a66d692cc45119c4af8eb63c6ff7ca5af13e`
- Fund 200 XLM: `db9d47e71a719e61d5057fc5656ea2c8c438951a68adf79eab328a8f92193c4d`
- Agent pay 40 XLM -> `true`: `93ffe2a1df1034a95a872bf56743431270a69df805afbf1a1821b453fed93156`
- Agent overspend 30 XLM (exceeds 60 provider cap) -> `false`, blocked event: `f76fa20233267f12697829d1bf2bd155fc2f612d463641458643531b56b5093e`

Explorer: https://stellar.expert/explorer/testnet/contract/CAPNT7V4T24DYHVXPKNFDMVD7AGGDVAHJNXCMGCF3CO55NMHMMKK7L2F

## Run it

Prereqs: Rust + `wasm32v1-none` target, Stellar CLI, Node 20+.

```sh
cargo test -p guardrail          # 8 unit tests
stellar contract build --package guardrail
stellar keys generate guard-owner --network testnet --fund
stellar keys generate guard-agent --network testnet --fund
stellar keys generate guard-provider --network testnet --fund
cd scripts && npm install && node deploy.mjs   # deploy + demo loop
node demo-agent.mjs            # autonomous agent: pay in-policy, overspend blocked
cd ../frontend && npm install && npm run dev   # dashboard (demo mode, no wallet)
npm run build                  # static build, GitHub Pages ready
```

Note: in this environment the Stellar CLI could not reach the testnet RPC
through the egress proxy, so `scripts/deploy.mjs` deploys/invokes via
`@stellar/stellar-sdk` against `https://soroban-testnet.stellar.org:443`.
On a normal network, `stellar contract deploy --network testnet` also works.

## Architecture

- `contracts/guardrail/` — Soroban contract (Rust, soroban-sdk 30), 8 tests.
- `frontend/` — React + Vite dashboard: owner/agent/provider views,
  spent-vs-cap gauges read live via Soroban RPC simulations, activity feed
  anchored on verified tx hashes, demo mode, optional Freighter connect.
- `scripts/deploy.mjs` — deploy + init + fund + demo loop.
- `scripts/demo-agent.mjs` — autonomous agent pay + overspend attempt.

Smart-account delegation (`__check_auth` guardrails) and off-chain policy
files are complementary; this is a standalone treasury primitive any agent
framework can call, with the blocked-attempt audit log first-class.

## Judging mapping

- **Working product (30):** live testnet contract, real paid/blocked txs,
  live dashboard, demo agent, demo mode.
- **Innovation (25):** blocked attempts as verifiable on-chain audit log.
- **Market fit (25):** agent payments (x402/MPP) need caps + audit.
- **Code quality (20):** small contract, 8 tests, typed frontend, scripts.

## Honest limitations

- Single agent / single token per treasury; caps are per UTC day.
- Blocked attempts still cost the agent a transaction fee (by design: the
  audit log is on-chain).
- No x402 facilitator integration yet — memo tagging only; MPP/x402 server
  demo is the next step.
- Frontend pay flow is a policy check mirroring the contract; Freighter
  connect is wired, browser signing is next.
- Soroban RPC event retention is short; activity feed anchors on verified
  tx hashes while counts/gauges are read live.
- Testnet only, mock value, unaudited.

## License

MIT — see [LICENSE](LICENSE).
