import * as StellarSdk from "@stellar/stellar-sdk";

export const CONTRACT_ID =
  "CAPNT7V4T24DYHVXPKNFDMVD7AGGDVAHJNXCMGCF3CO55NMHMMKK7L2F";
export const RPC_URL = "https://soroban-testnet.stellar.org:443";
export const EXPLORER = `https://stellar.expert/explorer/testnet/contract/${CONTRACT_ID}`;
// Read-only simulation source account (the contract owner). Simulations
// never sign or submit anything.
const SIM_SOURCE = "GC4VNWBBII7GPEZBL5OKEOY6CBQ3VE66RFKKL4LWBW7OJGHWM2XEZUKZ";
export const DEMO_PROVIDER =
  "GC3KXBYJT3WH3CW2UPAGMT4M5XTEI6RGCCFKXGIZCBTDGIM7GWSFVQ64";

const server = new StellarSdk.rpc.Server(RPC_URL);
const DECIMALS = 10_000_000; // XLM SAC: 7 decimals
export const toXlm = (base: bigint | number) => Number(base) / DECIMALS;

export interface GuardrailState {
  owner: string;
  agent: string;
  token: string;
  dailyCap: number;
  providerCap: number;
  paused: boolean;
  spentToday: number;
  remainingToday: number;
  spentWithProvider: number;
  providerAllowed: boolean;
  payments: number;
  blocked: number;
  balance: number;
}

async function simulate(fn: string, args: StellarSdk.xdr.ScVal[] = []) {
  const source = await server.getAccount(SIM_SOURCE);
  const tx = new StellarSdk.TransactionBuilder(source, {
    fee: "100000",
    networkPassphrase: StellarSdk.Networks.TESTNET,
  })
    .addOperation(
      StellarSdk.Operation.invokeContractFunction({
        contract: CONTRACT_ID,
        function: fn,
        args,
      }),
    )
    .setTimeout(30)
    .build();
  const sim = await server.simulateTransaction(tx);
  if (StellarSdk.rpc.Api.isSimulationError(sim)) {
    throw new Error(`${fn}: ${sim.error}`);
  }
  return StellarSdk.scValToNative(sim.result!.retval);
}

export async function fetchState(): Promise<GuardrailState> {
  const providerArg = new StellarSdk.Address(DEMO_PROVIDER).toScVal();
  const [config, spent, remaining, spentWith, allowed, counts, balance] =
    await Promise.all([
      simulate("config"),
      simulate("spent_today"),
      simulate("remaining_today"),
      simulate("spent_with", [providerArg]),
      simulate("is_allowed", [providerArg]),
      simulate("counts"),
      simulate("balance"),
    ]);
  const [owner, agent, token, dailyCap, providerCap, paused] = config;
  return {
    owner,
    agent,
    token,
    dailyCap: toXlm(dailyCap),
    providerCap: toXlm(providerCap),
    paused,
    spentToday: toXlm(spent),
    remainingToday: toXlm(remaining),
    spentWithProvider: toXlm(spentWith),
    providerAllowed: allowed,
    payments: Number(counts[0]),
    blocked: Number(counts[1]),
    balance: toXlm(balance),
  };
}

export interface ActivityItem {
  kind: "paid" | "blocked" | "fund" | "init" | "deploy";
  label: string;
  detail: string;
  hash: string;
}

// Verified testnet transactions from the live demo loop (2026-12-16).
// Soroban RPC event retention is short, so the feed anchors on these
// hashes; counts above are read live from the contract.
export const ACTIVITY: ActivityItem[] = [
  {
    kind: "blocked",
    label: "Blocked — demo agent overspend",
    detail: "Demo agent tried 25 XLM over the remaining headroom. Transferred 0, `blocked` event emitted.",
    hash: "f4f0aa3fbe9871c471d77ff7287765ffb0973a3f4aef1a3fa9ee664889f65a1a",
  },
  {
    kind: "paid",
    label: "Paid 10 XLM — demo agent",
    detail: "Autonomous demo agent paid the provider inside policy, memo x402:/data.",
    hash: "f558a2734c0158a290dd36d20872d5c4fd46beebd956d3a249ad4c460e19d80d",
  },
  {
    kind: "blocked",
    label: "Blocked — provider cap",
    detail: "Agent tried to pay 30 XLM more (60 XLM/day provider cap reached at 40). Transferred 0, `blocked` event emitted.",
    hash: "f76fa20233267f12697829d1bf2bd155fc2f612d463641458643531b56b5093e",
  },
  {
    kind: "paid",
    label: "Paid 40 XLM",
    detail: "Agent paid the allowlisted data provider, memo x402:/data. Inside both caps.",
    hash: "93ffe2a1df1034a95a872bf56743431270a69df805afbf1a1821b453fed93156",
  },
  {
    kind: "fund",
    label: "Treasury funded 200 XLM",
    detail: "Owner funded the contract with native XLM SAC.",
    hash: "db9d47e71a719e61d5057fc5656ea2c8c438951a68adf79eab328a8f92193c4d",
  },
  {
    kind: "init",
    label: "Policy set",
    detail: "Daily cap 100 XLM, per-provider cap 60 XLM, agent signer registered.",
    hash: "e896cd25751dbd231eb0b7fadd02a66d692cc45119c4af8eb63c6ff7ca5af13e",
  },
  {
    kind: "deploy",
    label: "Contract deployed",
    detail: "Guardrail deployed on Stellar testnet.",
    hash: "71a1635be306a7ae618ad7f99755d9501a10da30765acfaf233e0d08d192ea41",
  },
];

export const txUrl = (hash: string) =>
  `https://stellar.expert/explorer/testnet/tx/${hash}`;
export const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
