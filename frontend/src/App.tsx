import { useCallback, useEffect, useState } from "react";
import {
  ACTIVITY,
  CONTRACT_ID,
  DEMO_PROVIDER,
  EXPLORER,
  fetchState,
  short,
  txUrl,
  type GuardrailState,
} from "./stellar";

type Role = "owner" | "agent" | "provider";

// Mock snapshot for judges without a wallet / if RPC is unreachable.
// Mirrors the verified live loop: fund 200, pay 40, overspend blocked.
const DEMO: GuardrailState = {
  owner: "GC4VNWBBII7GPEZBL5OKEOY6CBQ3VE66RFKKL4LWBW7OJGHWM2XEZUKZ",
  agent: "GDLNGQ6SXRVNM3YSVF6HAYCLDY2W6LZIME4EYGNAHN4GVGQZMY7JK657",
  token: "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
  dailyCap: 100,
  providerCap: 60,
  paused: false,
  spentToday: 40,
  remainingToday: 60,
  spentWithProvider: 40,
  providerAllowed: true,
  payments: 1,
  blocked: 1,
  balance: 160,
};

function Gauge({ label, spent, cap }: { label: string; spent: number; cap: number }) {
  const pct = cap > 0 ? Math.min(100, (spent / cap) * 100) : 0;
  return (
    <div className="gauge">
      <div className="gauge-head">
        <span>{label}</span>
        <strong>
          {spent} / {cap} XLM
        </strong>
      </div>
      <div className="bar">
        <div className="fill" style={{ width: `${pct}%` }} />
      </div>
      <div className="gauge-sub">{cap - spent} XLM remaining today</div>
    </div>
  );
}

export default function App() {
  const [role, setRole] = useState<Role>("owner");
  const [demo, setDemo] = useState(false);
  const [state, setState] = useState<GuardrailState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [wallet, setWallet] = useState<string | null>(null);
  const [payAmount, setPayAmount] = useState("10");
  const [log, setLog] = useState<string[]>([]);

  const load = useCallback(async () => {
    setError(null);
    try {
      setState(await fetchState());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    if (!demo) void load();
  }, [demo, load]);

  const s = demo ? DEMO : state;

  async function connectFreighter() {
    try {
      const freighter = await import("@stellar/freighter-api");
      const access = await freighter.requestAccess();
      if (access.error) throw new Error(access.error);
      setWallet(access.address);
      setLog((l) => [`Freighter connected: ${short(access.address)} (testnet)`, ...l]);
    } catch (e) {
      setLog((l) => [
        `Freighter unavailable (${e instanceof Error ? e.message : e}). Demo mode works without a wallet.`,
        ...l,
      ]);
    }
  }

  function simulatePay() {
    if (!s) return;
    const amount = Number(payAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      setLog((l) => ["Enter a positive amount.", ...l]);
      return;
    }
    // Mirrors the contract's policy order exactly.
    const reason = s.paused
      ? "paused"
      : !s.providerAllowed
        ? "not_allow"
        : s.spentToday + amount > s.dailyCap
          ? "daily_cap"
          : s.spentWithProvider + amount > s.providerCap
            ? "prov_cap"
            : null;
    setLog((l) => [
      reason
        ? `⛔ pay(${amount} XLM) would be BLOCKED (${reason}) — transfers 0, blocked event emitted.`
        : `✅ pay(${amount} XLM) is inside policy — would transfer and emit paid event.`,
      ...l,
    ]);
  }

  return (
    <main>
      <header>
        <h1>🛡️ Agent Guardrail</h1>
        <p className="tagline">
          On-chain spending limits for AI agents on Stellar — daily cap,
          per-provider cap, provider allowlist. Over-limit attempts transfer
          nothing and leave a verifiable <code>blocked</code> event.
        </p>
        <p className="contract">
          Contract{" "}
          <a href={EXPLORER} target="_blank" rel="noreferrer">
            {CONTRACT_ID}
          </a>{" "}
          · Stellar testnet {demo ? "· DEMO MODE (mock data)" : "· live RPC reads"}
        </p>
        <div className="controls">
          <label>
            <input
              type="checkbox"
              checked={demo}
              onChange={(e) => setDemo(e.target.checked)}
            />{" "}
            Demo mode (no wallet)
          </label>
          <button onClick={connectFreighter}>
            {wallet ? `Freighter ${short(wallet)}` : "Connect Freighter"}
          </button>
          {!demo && <button onClick={() => void load()}>↻ Refresh</button>}
        </div>
      </header>

      {error && !demo && (
        <div className="error">
          Could not read the contract via Soroban RPC ({error}).{" "}
          <button onClick={() => void load()}>Retry</button> or enable Demo mode.
        </div>
      )}
      {!s && !error && <p>Loading live contract state…</p>}

      {s && (
        <>
          <section className="cards">
            <div className="card">
              <span>Treasury balance</span>
              <strong>{s.balance} XLM</strong>
            </div>
            <div className="card">
              <span>Payments / Blocked</span>
              <strong>
                {s.payments} / {s.blocked}
              </strong>
            </div>
            <div className="card">
              <span>Status</span>
              <strong>{s.paused ? "⏸ Paused" : "▶ Active"}</strong>
            </div>
            <div className="card">
              <span>Provider allowlisted</span>
              <strong>{s.providerAllowed ? "Yes" : "No"}</strong>
            </div>
          </section>

          <section className="gauges">
            <Gauge label="Daily cap" spent={s.spentToday} cap={s.dailyCap} />
            <Gauge
              label="Per-provider cap (data provider)"
              spent={s.spentWithProvider}
              cap={s.providerCap}
            />
          </section>

          <nav className="roles">
            {(["owner", "agent", "provider"] as Role[]).map((r) => (
              <button
                key={r}
                className={role === r ? "active" : ""}
                onClick={() => setRole(r)}
              >
                {r === "owner" ? "👑 Owner" : r === "agent" ? "🤖 AI Agent" : "🏪 Provider"}
              </button>
            ))}
          </nav>

          <section className="panel">
            {role === "owner" && (
              <>
                <h2>Owner console</h2>
                <p>
                  Owner <code>{short(s.owner)}</code> sets policy: daily cap{" "}
                  {s.dailyCap} XLM, per-provider cap {s.providerCap} XLM,
                  allowlist, pause, agent rotation, withdraw anytime. The
                  agent can never exceed these — enforcement is in the
                  contract, not a backend promise.
                </p>
              </>
            )}
            {role === "agent" && (
              <>
                <h2>Agent console</h2>
                <p>
                  Agent <code>{short(s.agent)}</code> pays allowlisted
                  providers with an x402/MPP memo tag. Try an amount — the
                  check below mirrors the contract's exact policy order:
                </p>
                <div className="payrow">
                  <input
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                    inputMode="decimal"
                    aria-label="Amount in XLM"
                  />
                  <span>XLM → provider {short(DEMO_PROVIDER)}</span>
                  <button onClick={simulatePay}>Check pay()</button>
                </div>
                <p className="hint">
                  Remaining today: {s.remainingToday} XLM · provider headroom:{" "}
                  {s.providerCap - s.spentWithProvider} XLM
                </p>
              </>
            )}
            {role === "provider" && (
              <>
                <h2>Provider view</h2>
                <p>
                  Provider <code>{short(DEMO_PROVIDER)}</code> has received{" "}
                  {s.spentWithProvider} XLM today under a {s.providerCap}{" "}
                  XLM/day cap. Blocked attempts are public events, so a
                  provider can verify why a payment did not arrive — no
                  silent failures.
                </p>
              </>
            )}
            {log.length > 0 && (
              <ul className="log">
                {log.map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ul>
            )}
          </section>

          <section className="panel">
            <h2>Activity — verifiable on-chain</h2>
            <ul className="activity">
              {ACTIVITY.map((a) => (
                <li key={a.hash} className={a.kind}>
                  <strong>{a.label}</strong> — {a.detail}{" "}
                  <a href={txUrl(a.hash)} target="_blank" rel="noreferrer">
                    tx {a.hash.slice(0, 8)}…
                  </a>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}

      <footer>
        Stellar Hacks: Full Orbit · Soroban treasury primitive for agent
        payments (x402 / MPP memo tagging) · Testnet only, mock value,
        unaudited.
      </footer>
    </main>
  );
}
