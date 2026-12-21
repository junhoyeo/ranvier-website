// SPDX-License-Identifier: AGPL-3.0-or-later
import { Agents } from "./agents";
import { BrandBand } from "./brand-band";
import { SectionLabel } from "./components";
import { Features } from "./features";
import { FAQ, Footer } from "./footer";
import { HeroArt } from "./hero-art";
import { Header, StickyActions } from "./navigation";
import { Simulator } from "./simulator";

function Hero() {
  return (
    <section id="hero" className="relative overflow-hidden bg-navy-950 text-white" aria-labelledby="hero-title">
      <div className="absolute inset-0 bg-[radial-gradient(75%_55%_at_50%_78%,#1a2f9e_0%,#0b1550_45%,#030520_85%)]" aria-hidden="true"></div>
      <div className="absolute inset-0 grid-field" aria-hidden="true"></div>
      <HeroArt>
        <div className="mx-auto flex flex-col items-center px-4 text-center sm:px-6">
          <SectionLabel dark>Ranvier network</SectionLabel>
          <h1
            id="hero-title"
            className="mt-4 max-w-[22ch] text-[min(12vw,3rem)]/none font-light tracking-tight text-balance sm:text-6xl lg:text-7xl short-screen:max-w-none short-screen:text-[min(4.85vw,3.5rem)]/none"
          >
            Move execution for agents that move money
          </h1>
          <p className="mt-5 max-w-[44ch] text-lg text-pretty text-white/70 max-[23rem]:text-base sm:text-xl short-screen:max-w-[63ch] short-screen:text-balance short-screen:text-lg">
            Ranvier runs Move programs for Bittensor. Your agent trades inside a vault that enforces the limits you
            signed, and you can verify a proven swap in your browser.
          </p>
          <div className="mt-7 flex flex-wrap items-center justify-center gap-x-6 gap-y-4">
            <a
              href="/app/"
              className="rounded-md bg-glass px-4 py-3 text-base font-medium text-navy-950 hover:bg-white focus-visible:outline-offset-2"
            >
              Try the demo
            </a>
            <a href="#mandate" className="flex items-center gap-x-2 text-base font-medium text-white hover:text-glass">
              Sign a test mandate
              <svg viewBox="0 0 16 16" className="size-4 shrink-0 fill-current" aria-hidden="true">
                <path fillRule="evenodd" clipRule="evenodd" d="M2 8a.75.75 0 0 1 .75-.75h8.69L8.22 4.03a.75.75 0 0 1 1.06-1.06l4.5 4.5a.75.75 0 0 1 0 1.06l-4.5 4.5a.75.75 0 0 1-1.06-1.06l3.22-3.22H2.75A.75.75 0 0 1 2 8Z" />
              </svg>
            </a>
          </div>
        </div>
      </HeroArt>
    </section>
  );
}

function RecordedTrade() {
  const figures = [
    ["tUSDC swapped", "100", "sm:pr-6"],
    ["tBTC filled", "0.00124937", "border-t border-zinc-950/10 sm:border-t-0 sm:border-l sm:pl-6 lg:pr-6"],
    ["Bytes of SP1 proof", "356", "border-t border-zinc-950/10 sm:pr-6 lg:border-t-0 lg:border-l lg:pl-6"],
    ["Private settlement block", "#786", "border-t border-zinc-950/10 sm:border-l sm:pl-6 lg:border-t-0"],
  ];

  return (
    <section className="border-b border-zinc-950/10 bg-white" aria-label="Recorded test trade">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <dl className="grid sm:grid-cols-2 lg:grid-cols-4">
          {figures.map(([label, value, edges]) => (
            <div key={label} className={`flex flex-col gap-y-2 py-6 lg:py-10 ${edges}`}>
              <dt className="font-mono text-sm tracking-wide text-zinc-500 uppercase">{label}</dt>
              <dd className="order-first text-4xl font-light tracking-tight tabular-nums lg:text-3xl xl:text-4xl">{value}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}

function Step({ title, icon, children }) {
  return (
    <div>
      <dt className="flex flex-col gap-y-5 text-xl font-medium">
        <svg viewBox="0 0 24 24" fill="none" strokeWidth="1.5" className="size-6 shrink-0 stroke-signal-ink" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d={icon} />
        </svg>
        {title}
      </dt>
      <dd className="mt-3 text-base text-pretty text-zinc-600">{children}</dd>
    </div>
  );
}

function Introduction() {
  return (
    <section className="bg-white py-24 sm:py-32" aria-labelledby="intro-title">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <h2 id="intro-title" className="max-w-[30ch] text-4xl font-light tracking-tight text-balance sm:text-5xl">
          Give your agent a budget and keep the key
        </h2>
        <p className="mt-6 max-w-[48ch] text-lg text-pretty text-zinc-600">
          Trading agents need room to act. Ranvier gives them a vault with fixed rules, so a bad prompt or a buggy
          model stays inside the limits you signed.
        </p>
        <dl className="mt-16 grid gap-x-12 gap-y-12 md:grid-cols-3">
          <Step
            title="Sign the rules"
            icon="m16.862 4.487 1.687-1.688a1.875 1.875 0 1 1 2.652 2.652L10.582 16.07a4.5 4.5 0 0 1-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 0 1 1.13-1.897l8.932-8.931Zm0 0L19.5 7.125M18 14v4.75A2.25 2.25 0 0 1 15.75 21H5.25A2.25 2.25 0 0 1 3 18.75V8.25A2.25 2.25 0 0 1 5.25 6H10"
          >
            Set a budget, a limit per trade, a slippage cap and an expiry. Your wallet signs them as one EIP-712
            message.
          </Step>
          <Step
            title="Let the vault refuse"
            icon="M9 12.75 11.25 15 15 9.75m-3-7.036A11.959 11.959 0 0 1 3.598 6 11.99 11.99 0 0 0 3 9.749c0 5.592 3.824 10.29 9 11.623 5.176-1.332 9-6.03 9-11.622 0-1.31-.21-2.571-.598-3.751h-.152c-3.196 0-6.1-1.248-8.25-3.285Z"
          >
            The Move vault checks every order before a balance changes. An order over your limit or a transfer to
            an outside address aborts with an error code.
          </Step>
          <Step
            title="Check the result"
            icon="M9 12.75 11.25 15 15 9.75M21 12c0 1.268-.63 2.39-1.593 3.068a3.745 3.745 0 0 1-1.043 3.296 3.745 3.745 0 0 1-3.296 1.043A3.745 3.745 0 0 1 12 21c-1.268 0-2.39-.63-3.068-1.593a3.746 3.746 0 0 1-3.296-1.043 3.745 3.745 0 0 1-1.043-3.296A3.745 3.745 0 0 1 3 12c0-1.268.63-2.39 1.593-3.068a3.745 3.745 0 0 1 1.043-3.296 3.746 3.746 0 0 1 3.296-1.043A3.746 3.746 0 0 1 12 3c1.268 0 2.39.63 3.068 1.593a3.746 3.746 0 0 1 3.296 1.043 3.746 3.746 0 0 1 1.043 3.296A3.745 3.745 0 0 1 21 12Z"
          >
            An SP1 proof shows that a signed swap produced the recorded balances. Verify a recorded trade in your
            browser without connecting a wallet.
          </Step>
        </dl>
      </div>
    </section>
  );
}

function Mandate() {
  return (
    <section id="mandate" className="bg-zinc-50 py-24 sm:py-32" aria-labelledby="mandate-title">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <SectionLabel>Autopilot simulator</SectionLabel>
        <h2 id="mandate-title" className="mt-4 max-w-[30ch] text-4xl font-light tracking-tight text-balance sm:text-5xl">
          Try to break your own mandate
        </h2>
        <p className="mt-6 max-w-[48ch] text-lg text-pretty text-zinc-600">
          Change the terms, then pick what the agent tries next. This page repeats four of the vault checks in your
          browser. No wallet is connected and no funds move.
        </p>
        <Simulator />
      </div>
    </section>
  );
}

export default function NetworkPage() {
  return (
    <>
      <a
        href="#main"
        className="sr-only rounded-md bg-white px-3 py-2 text-sm font-medium focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50"
      >
        Skip to content
      </a>
      <div className="isolate">
        <Header />
        <main id="main">
          <Hero />
          <RecordedTrade />
          <Introduction />
          <Agents />
          <Mandate />
          <Features />
          <BrandBand />
          <FAQ />
        </main>
        <Footer />
        <StickyActions />
      </div>
    </>
  );
}
