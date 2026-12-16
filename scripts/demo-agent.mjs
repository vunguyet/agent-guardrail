// Demo AI agent: pays an allowlisted provider inside policy, then attempts
// an over-cap payment and shows the on-chain `blocked` outcome.
// Usage: cd scripts && npm install && node demo-agent.mjs
// Secrets come from stellar-cli identities (guard-agent), never printed.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import * as StellarSdk from "@stellar/stellar-sdk";

const RPC = "https://soroban-testnet.stellar.org:443";
const PASSPHRASE = StellarSdk.Networks.TESTNET;
const deployment = JSON.parse(
  fs.readFileSync(new URL("./deployment.json", import.meta.url), "utf8"),
);
const CONTRACT = deployment.contractId;
const PROVIDER = deployment.provider;
const XLM = 10_000_000n;
const server = new StellarSdk.rpc.Server(RPC);

function keypair(name) {
  const secret = execFileSync("stellar", ["keys", "secret", name], {
    encoding: "utf8",
  }).trim();
  return StellarSdk.Keypair.fromSecret(secret);
}
const agent = keypair("guard-agent");
console.log(`🤖 Agent ${agent.publicKey()}`);
console.log(`🛡️  Guardrail ${CONTRACT}`);

const addr = (a) => new StellarSdk.Address(a).toScVal();
const i128 = (n) => StellarSdk.nativeToScVal(n, { type: "i128" });

async function invoke(fn, args, signer = agent) {
  const account = await server.getAccount(signer.publicKey());
  let tx = new StellarSdk.TransactionBuilder(account, {
    fee: "1000000",
    networkPassphrase: PASSPHRASE,
  })
    .addOperation(
      StellarSdk.Operation.invokeContractFunction({
        contract: CONTRACT,
        function: fn,
        args,
      }),
    )
    .setTimeout(120)
    .build();
  const sim = await server.simulateTransaction(tx);
  if (StellarSdk.rpc.Api.isSimulationError(sim)) {
    throw new Error(`simulation failed: ${sim.error}`);
  }
  tx = StellarSdk.rpc.assembleTransaction(tx, sim).build();
  tx.sign(signer);
  const sent = await server.sendTransaction(tx);
  if (sent.status === "ERROR") throw new Error(JSON.stringify(sent));
  let got = await server.getTransaction(sent.hash);
  for (let i = 0; i < 30 && got.status === "NOT_FOUND"; i++) {
    await new Promise((r) => setTimeout(r, 2000));
    got = await server.getTransaction(sent.hash);
  }
  if (got.status !== "SUCCESS") throw new Error(`tx ${sent.hash} ${got.status}`);
  return { hash: sent.hash, result: StellarSdk.scValToNative(got.returnValue) };
}

async function view(fn, args = []) {
  const account = await server.getAccount(agent.publicKey());
  const tx = new StellarSdk.TransactionBuilder(account, {
    fee: "100000",
    networkPassphrase: PASSPHRASE,
  })
    .addOperation(
      StellarSdk.Operation.invokeContractFunction({
        contract: CONTRACT,
        function: fn,
        args,
      }),
    )
    .setTimeout(30)
    .build();
  const sim = await server.simulateTransaction(tx);
  if (StellarSdk.rpc.Api.isSimulationError(sim)) throw new Error(sim.error);
  return StellarSdk.scValToNative(sim.result.retval);
}

const [, , , dailyCap, providerCap] = await view("config");
const spentToday = await view("spent_today");
const spentProvider = await view("spent_with", [addr(PROVIDER)]);
const headroom = [dailyCap - spentToday, providerCap - spentProvider].reduce(
  (a, b) => (a < b ? a : b),
);
console.log(
  `📊 Spent today ${Number(spentToday) / 1e7} XLM · provider ${Number(spentProvider) / 1e7} XLM · headroom ${Number(headroom) / 1e7} XLM`,
);

const memo = StellarSdk.nativeToScVal("x402:/data", { type: "string" });
if (headroom > 0n) {
  const payAmount = headroom < 10n * XLM ? headroom : 10n * XLM;
  const r = await invoke("pay", [addr(PROVIDER), i128(payAmount), memo]);
  console.log(
    `✅ pay ${Number(payAmount) / 1e7} XLM -> ${r.result}  tx ${r.hash}`,
  );
} else {
  console.log("ℹ️  No headroom left today; skipping in-policy payment.");
}

const overAmount = 25n * XLM;
const over = await invoke("pay", [addr(PROVIDER), i128(overAmount), memo]);
console.log(
  `⛔ pay ${Number(overAmount) / 1e7} XLM (over cap) -> ${over.result}  tx ${over.hash}`,
);
console.log(
  over.result === false
    ? "   Blocked as designed: 0 transferred, `blocked` event on-chain."
    : "   Unexpected: over-cap payment went through!",
);

const [payments, blocked] = await view("counts");
console.log(`🏁 Totals: ${payments} payments, ${blocked} blocked attempts`);
console.log(
  `🔎 https://stellar.expert/explorer/testnet/contract/${CONTRACT}`,
);
