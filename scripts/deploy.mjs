// Deploy + demo loop for Agent Payment Guardrail on Stellar testnet.
// Secrets are read from stellar-cli identity files (chmod 600), never printed.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as StellarSdk from "@stellar/stellar-sdk";

const RPC = "https://soroban-testnet.stellar.org:443";
const PASSPHRASE = "Test SDF Network ; September 2015";
const XLM_SAC = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
const server = new StellarSdk.rpc.Server(RPC);

import { execFileSync } from "node:child_process";
function keypair(name) {
  // identity files store a seed phrase; ask the CLI for the secret key
  // in-process only — it is never printed or written anywhere.
  const secret = execFileSync("stellar", ["keys", "secret", name], {
    encoding: "utf8",
  }).trim();
  return StellarSdk.Keypair.fromSecret(secret);
}
const owner = keypair("guard-owner");
const agent = keypair("guard-agent");
const provider = keypair("guard-provider");
console.log("owner", owner.publicKey());
console.log("agent", agent.publicKey());
console.log("provider", provider.publicKey());

async function send(kp, ops) {
  const account = await server.getAccount(kp.publicKey());
  let tx = new StellarSdk.TransactionBuilder(account, {
    fee: "1000000",
    networkPassphrase: PASSPHRASE,
  });
  for (const op of ops) tx = tx.addOperation(op);
  tx = tx.setTimeout(120).build();
  const sim = await server.simulateTransaction(tx);
  if (StellarSdk.rpc.Api.isSimulationError(sim)) {
    throw new Error("simulation failed: " + JSON.stringify(sim.error));
  }
  tx = StellarSdk.rpc.assembleTransaction(tx, sim).build();
  tx.sign(kp);
  const sent = await server.sendTransaction(tx);
  if (sent.status === "ERROR") throw new Error("send error " + JSON.stringify(sent));
  let got = await server.getTransaction(sent.hash);
  for (let i = 0; i < 30 && got.status === "NOT_FOUND"; i++) {
    await new Promise((r) => setTimeout(r, 2000));
    got = await server.getTransaction(sent.hash);
  }
  if (got.status !== "SUCCESS") throw new Error("tx " + sent.hash + " status " + got.status);
  return { hash: sent.hash, result: got.returnValue };
}

const wasm = fs.readFileSync(
  new URL("../target/wasm32v1-none/release/guardrail.wasm", import.meta.url)
);
const upload = await send(owner, [StellarSdk.Operation.uploadContractWasm({ wasm })]);
const wasmHash = StellarSdk.scValToNative(upload.result);
console.log("wasm uploaded tx", upload.hash);

const create = await send(owner, [
  StellarSdk.Operation.createCustomContract({
    address: new StellarSdk.Address(owner.publicKey()),
    wasmHash,
  }),
]);
const contractId = StellarSdk.scValToNative(create.result);
console.log("contract", contractId, "deploy tx", create.hash);

const addr = (a) => new StellarSdk.Address(a).toScVal();
const i128 = (n) => StellarSdk.nativeToScVal(BigInt(n), { type: "i128" });
const call = (fn, args) =>
  StellarSdk.Operation.invokeContractFunction({ contract: contractId, function: fn, args });

// daily cap 100 XLM, provider cap 60 XLM (7 decimals)
let r = await send(owner, [
  call("init", [addr(owner.publicKey()), addr(agent.publicKey()), addr(XLM_SAC), i128(1_000_000_000), i128(600_000_000)]),
]);
console.log("init tx", r.hash);

// fund treasury 200 XLM via SAC transfer owner -> contract
r = await send(owner, [
  StellarSdk.Operation.invokeContractFunction({
    contract: XLM_SAC,
    function: "transfer",
    args: [addr(owner.publicKey()), addr(contractId), i128(2_000_000_000)],
  }),
]);
console.log("fund 200 XLM tx", r.hash);

r = await send(owner, [call("allow_provider", [addr(provider.publicKey()), StellarSdk.nativeToScVal(true)])]);
console.log("allow provider tx", r.hash);

const memo = StellarSdk.nativeToScVal("x402:/data", { type: "string" });
r = await send(agent, [call("pay", [addr(provider.publicKey()), i128(400_000_000), memo])]);
console.log("agent pay 40 XLM tx", r.hash, "result", StellarSdk.scValToNative(r.result));

r = await send(agent, [call("pay", [addr(provider.publicKey()), i128(300_000_000), memo])]);
console.log("agent overspend 30 XLM (provider cap) tx", r.hash, "result", StellarSdk.scValToNative(r.result));

const evidence = {
  contractId,
  owner: owner.publicKey(),
  agent: agent.publicKey(),
  provider: provider.publicKey(),
  token: XLM_SAC,
  network: "testnet",
};
fs.writeFileSync(new URL("./deployment.json", import.meta.url), JSON.stringify(evidence, null, 2));
console.log("wrote deployment.json");
