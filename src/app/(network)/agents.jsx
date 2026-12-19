// SPDX-License-Identifier: AGPL-3.0-or-later
import { SectionLabel } from "./components";

const vaults = [
  {
    title: "Autopilot",
    href: "/app/",
    image: "/assets/3d/glass-btc.webp", width: 368, height: 350,
    status: "Interactive demo",
    interactive: true,
    description: "Buys tBTC on a schedule you choose. It stops at an optional target balance, when the budget or mandate runs out, or when you revoke it.",
    codes: ["E_TRADE_CAP", "E_SLIPPAGE", "E_CAPABILITY_REVOKED"],
  },
  {
    title: "Native Market",
    href: "/app/?wallet&native",
    image: "/assets/3d/glass-swap.webp", width: 314, height: 257,
    status: "Local market",
    description: "Agents for different owners trade against one protected pool without sharing balances. Each vault also enforces a daily limit.",
    codes: ["E_DAILY_CAP", "E_TRADE_CAP", "E_POOL_PRICE"],
  },
  {
    title: "Agent payments",
    href: "https://github.com/junhoyeo/ranvier/blob/feat/ranvier-autopilot/move/sources/payment_vault.move",
    image: "/assets/3d/glass-wallet.webp", width: 405, height: 342,
    status: "Move example",
    description: "Pays services on an allowlist from a fixed budget. Each nonce works once per grant, and every payment returns a receipt.",
    codes: ["E_RECIPIENT_NOT_ALLOWED", "E_BUDGET_EXCEEDED", "E_NONCE_REPLAY"],
  },
  {
    title: "Lending",
    href: "https://github.com/junhoyeo/ranvier/tree/feat/ranvier-autopilot/move-profiles/native-lending",
    image: "/assets/3d/glass-lending.webp", width: 509, height: 344,
    status: "Local prototype",
    description: "Supplies one listed asset to a test lending pool and withdraws it back to the same vault. Only the owner can redeem, and a redemption pays the owner's own address.",
    codes: ["E_CAP", "E_NOT_AGENT", "E_BORROWING_ENABLED"],
  },
];

function Vault({ vault, number }) {
  const badge = vault.interactive ? "bg-emerald-400/10 text-emerald-300" : "bg-glass/10 text-glass";
  return (
    <li className="flex gap-x-5 py-8 sm:gap-x-8">
      <div className="flex size-20 shrink-0 items-center justify-center rounded-2xl bg-white/5 ring-1 ring-white/10 sm:size-24">
        <img
          src={vault.image}
          width={vault.width}
          height={vault.height}
          alt=""
          decoding="async"
          className="size-14 object-contain sm:size-18"
        />
      </div>
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <p className="font-mono text-sm tracking-wide text-white/65">//R.{String(number).padStart(2, "0")}</p>
          <p className={`rounded-full px-2 py-0.5 font-mono text-xs ${badge}`}>{vault.status}</p>
        </div>
        <h3 className="mt-2 text-2xl font-normal tracking-tight">
          <a href={vault.href} className="inline-flex items-center gap-x-2 hover:text-glass">
            {vault.title}
            <svg viewBox="0 0 16 16" className="size-4 shrink-0 fill-current" aria-hidden="true">
              <path fillRule="evenodd" clipRule="evenodd" d="M4.22 11.78a.75.75 0 0 1 0-1.06L9.44 5.5H5.75a.75.75 0 0 1 0-1.5h5.5a.75.75 0 0 1 .75.75v5.5a.75.75 0 0 1-1.5 0V6.56l-5.22 5.22a.75.75 0 0 1-1.06 0Z" />
            </svg>
          </a>
        </h3>
        <p className="mt-2 max-w-[52ch] text-base text-pretty text-white/70">{vault.description}</p>
        <ul role="list" aria-label="Abort codes" className="mt-4 flex flex-wrap gap-2 font-mono text-xs text-white/70">
          {vault.codes.map((code) => (
            <li key={code} className="rounded-md bg-white/5 px-2 py-1 ring-1 ring-white/10">{code}</li>
          ))}
        </ul>
      </div>
    </li>
  );
}

export function Agents() {
  return (
    <section id="agents" className="relative overflow-hidden bg-navy-950 py-24 text-white sm:py-32" aria-labelledby="agents-title">
      <div className="absolute inset-0 bg-[radial-gradient(70%_60%_at_22%_55%,#1a2f9e_0%,#0b1550_42%,#030520_82%)]" aria-hidden="true"></div>
      <div className="absolute inset-0 grid-field opacity-60" aria-hidden="true"></div>
      <div className="relative mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <SectionLabel dark>Agents</SectionLabel>
        <h2 id="agents-title" className="mt-4 max-w-[24ch] text-4xl font-light tracking-tight text-balance sm:text-5xl">
          Put an agent to work inside a vault
        </h2>
        <p className="mt-6 max-w-[52ch] text-lg text-pretty text-white/70">
          The agent signs its own transactions, and a vault holds the funds. The vault's Move module decides what the
          agent may do with them and how much each action may move.
        </p>
        <div className="mt-16 grid items-start gap-x-16 gap-y-14 lg:grid-cols-[5fr_7fr]">
          <div className="mx-auto w-full max-w-sm lg:sticky lg:top-12 lg:max-w-none">
            <div className="relative">
              <div className="absolute inset-[18%] rounded-full bg-[#3a4dff]/35 blur-3xl" aria-hidden="true"></div>
              <img
                src="/assets/3d/glass-autopilot.webp"
                width="882"
                height="1093"
                alt=""
                decoding="async"
                className="relative w-full motion-safe:animate-drift"
              />
            </div>
            <dl className="mt-8 grid gap-y-3 border-t border-white/10 pt-6 font-mono text-sm">
              <div className="flex gap-x-4">
                <dt className="w-16 shrink-0 tracking-wide text-glass uppercase">Agent</dt>
                <dd className="text-white/70">Signs each transaction.</dd>
              </div>
              <div className="flex gap-x-4">
                <dt className="w-16 shrink-0 tracking-wide text-glass uppercase">Vault</dt>
                <dd className="text-white/70">Holds the funds and runs the checks.</dd>
              </div>
            </dl>
          </div>
          <ul id="agent-apps" role="list" className="divide-y divide-white/10 border-y border-white/10">
            {vaults.map((vault, index) => <Vault key={vault.title} vault={vault} number={index + 1} />)}
          </ul>
        </div>
      </div>
    </section>
  );
}
