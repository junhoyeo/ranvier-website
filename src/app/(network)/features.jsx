// SPDX-License-Identifier: AGPL-3.0-or-later
import { SectionLabel } from "./components";

function Feature({ title, illustration, wide = false, children }) {
  return (
    <div className={wide ? "lg:col-span-7" : "lg:col-span-5"}>
      <div className="relative h-72 overflow-hidden rounded-2xl bg-navy-950 bg-[radial-gradient(90%_120%_at_50%_120%,#1a2f9e_0%,#060b33_60%)] sm:h-80" aria-hidden="true">
        {illustration}
      </div>
      <dt className="mt-8 text-2xl font-normal tracking-tight sm:text-3xl">{title}</dt>
      <dd className="mt-3 max-w-[56ch] text-base text-pretty text-zinc-600">{children}</dd>
    </div>
  );
}

function Orders() {
  return (
    <>
      <p className="text-2xl text-white/40 sm:text-3xl">40</p>
      <p className="text-2xl text-white/70 sm:text-3xl">80</p>
      <p className="text-2xl text-white sm:text-3xl">95</p>
      <p className="text-2xl text-signal-soft line-through decoration-1 sm:text-3xl">150</p>
      <p className="text-2xl text-white/70 sm:text-3xl">60</p>
      <p className="text-2xl text-signal-soft line-through decoration-1 sm:text-3xl">2,500</p>
    </>
  );
}

function LimitReadout() {
  return (
    <>
      <div className="absolute inset-0 grid-field opacity-60"></div>
      <div className="absolute inset-0 flex items-center justify-center gap-x-5 px-5 sm:gap-x-8">
        <div className="relative h-56 overflow-hidden [mask-image:linear-gradient(to_bottom,transparent,black_30%,black_70%,transparent)]">
          <div className="flex flex-col items-end gap-y-3 font-light tracking-tight whitespace-nowrap tabular-nums motion-safe:animate-scroll">
            <Orders />
            <Orders />
          </div>
        </div>
        <div className="flex size-20 shrink-0 items-center justify-center rounded-full bg-white/5 ring-1 ring-white/20 backdrop-blur sm:size-24">
          <img src="/assets/3d/glass-lock.webp" width="332" height="360" alt="" decoding="async" className="size-12 object-contain sm:size-15" />
        </div>
        <div className="shrink-0">
          <p className="text-3xl font-light tracking-tight text-white tabular-nums sm:text-4xl">100</p>
          <p className="mt-1 font-mono text-sm tracking-wide text-glass uppercase">tUSDC limit</p>
        </div>
      </div>
    </>
  );
}

function ProofRing() {
  return (
    <div className="absolute inset-0 flex items-center justify-center">
      <div className="relative size-44">
        <div className="absolute inset-0 rounded-full ring-1 ring-glass/50"></div>
        <div className="absolute inset-0 motion-safe:animate-orbit">
          <span className="absolute -top-1 left-1/2 size-2 -translate-x-1/2 rounded-sm bg-signal shadow-[0_0_16px_4px_rgb(244_90_27/0.6)]"></span>
        </div>
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-y-2">
          <img src="/assets/3d/glass-receipt.webp" width="329" height="362" alt="" decoding="async" className="size-16 object-contain" />
          <p className="font-mono text-sm tracking-wide text-white/80 uppercase">356 B</p>
        </div>
      </div>
    </div>
  );
}

function Replay() {
  return (
    <>
      <div className="absolute inset-0 grid grid-cols-2 gap-px p-8 font-mono text-sm text-white/70">
        <div className="flex min-w-0 flex-col justify-center gap-y-2 pr-4">
          <p className="tracking-wide text-glass uppercase">Miner</p>
          <p>Runs the batch</p>
          <p className="truncate">root 0x917b…eb54</p>
        </div>
        <div className="flex min-w-0 flex-col justify-center gap-y-2 border-l border-white/15 pl-4">
          <p className="tracking-wide text-glass uppercase">Validator</p>
          <p>Replays it</p>
          <p className="truncate">root 0x917b…eb54</p>
        </div>
      </div>
      <p className="absolute inset-x-0 bottom-6 text-center font-mono text-sm tracking-wide text-emerald-300 uppercase">Outputs match</p>
    </>
  );
}

function Settlement() {
  const records = [
    ["Proof registered", 781],
    ["Balances settled", 786],
    ["Finality checked", 1024],
  ];

  return (
    <div className="absolute inset-0 flex flex-col justify-center gap-y-5 px-6 sm:px-14">
      {records.map(([label, block]) => (
        <div key={block} className="flex items-center justify-between gap-x-4">
          <p className="min-w-0 text-2xl font-light tracking-tight whitespace-nowrap text-white/90 sm:text-4xl">{label}</p>
          <p className="font-mono text-sm text-glass tabular-nums max-sm:hidden">#{block}</p>
          <span className="flex h-8 w-14 shrink-0 items-center justify-end rounded-full bg-linear-to-r from-[#3a4dff] to-glass p-1 sm:h-9 sm:w-16">
            <span className="size-6 rounded-full bg-white sm:size-7"></span>
          </span>
        </div>
      ))}
    </div>
  );
}

export function Features() {
  return (
    <section id="features" className="bg-white py-24 sm:py-32" aria-labelledby="features-title">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <SectionLabel>Features</SectionLabel>
        <h2 id="features-title" className="mt-4 max-w-[30ch] text-4xl font-light tracking-tight text-balance sm:text-5xl">
          Checks at every step of a trade
        </h2>
        <p className="mt-6 max-w-[48ch] text-lg text-pretty text-zinc-600">
          Each part of a trade can be checked by someone who did not run it: the rules, the execution and the
          settlement record.
        </p>
        <dl className="mt-16 grid gap-x-12 gap-y-14 lg:grid-cols-12">
          <Feature title="A hard ceiling on every order" illustration={<LimitReadout />} wide>
            The vault compares each order with the limit you signed and aborts anything larger. The check runs in
            Move, so it holds even when the agent is wrong.
          </Feature>
          <Feature title="A proof that fits in 356 bytes" illustration={<ProofRing />}>
            An SP1 Groth16 proof shows that the signed Move transaction produced the recorded balances. The app
            verifies it in your browser.
          </Feature>
          <Feature title="Two runs, one answer" illustration={<Replay />}>
            In the local network, a miner runs the signed transactions and a validator repeats the work from the
            same starting state. A result is accepted only when the two outputs match.
          </Feature>
          <Feature title="Settlement you can inspect" illustration={<Settlement />} wide>
            On a private Subtensor test chain, the recorded swap registered its proof at block 781, settled at block
            786 and reached finality checkpoint 1024. The app shows each record.
          </Feature>
        </dl>
      </div>
    </section>
  );
}
