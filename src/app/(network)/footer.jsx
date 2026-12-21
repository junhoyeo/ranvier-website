// SPDX-License-Identifier: AGPL-3.0-or-later
import { Brand } from "./components";

function Question({ title, open = false, children }) {
  return (
    <details name="faq" className="group py-6" open={open}>
      <summary className="flex cursor-pointer list-none items-start justify-between gap-x-6 text-lg font-medium">
        {title}
        <svg viewBox="0 0 20 20" className="size-5 shrink-0 fill-zinc-500 group-open:rotate-180" aria-hidden="true">
          <path fillRule="evenodd" clipRule="evenodd" d="M5.22 8.22a.75.75 0 0 1 1.06 0L10 11.94l3.72-3.72a.75.75 0 1 1 1.06 1.06l-4.25 4.25a.75.75 0 0 1-1.06 0L5.22 9.28a.75.75 0 0 1 0-1.06Z" />
        </svg>
      </summary>
      <p className="mt-4 max-w-[56ch] text-base text-pretty text-zinc-600">{children}</p>
    </details>
  );
}

export function FAQ() {
  return (
    <section id="faq" className="bg-white py-24 sm:py-32" aria-labelledby="faq-title">
      <div className="mx-auto grid max-w-7xl gap-x-12 gap-y-10 px-4 sm:px-6 lg:grid-cols-[5fr_7fr] lg:px-8">
        <h2 id="faq-title" className="text-4xl font-light tracking-tight sm:text-5xl">FAQs</h2>
        <div className="divide-y divide-zinc-950/10 border-y border-zinc-950/10">
          <Question title="What does Ranvier run?" open>
            Ranvier executes signed Move transactions on the pinned Aptos Move VM for Bittensor. Apps such as
            Autopilot write their rules as Move modules, so the rules travel with the funds.
          </Question>
          <Question title="Can my agent withdraw the funds?">
            No. In the Autopilot vault the agent can only submit orders that fit the signed mandate. A withdrawal
            needs the owner's signature, and the vault rejects a transfer from the agent to an outside address.
          </Question>
          <Question title="What does the SP1 proof show?">
            It shows that the signed Move transaction, run from the recorded starting state, produced the recorded
            balances. It does not show that a trade was a good idea, and the recorded runs use test assets on a
            private chain.
          </Question>
          <Question title="Can I use real funds today?">
            No. Ranvier is a research prototype and has not been externally audited. The demo uses tUSDC and tBTC
            test tokens, and settlement has run only on private test chains.
          </Question>
          <Question title="Why Move?">
            Move treats coins as resources that cannot be copied or silently dropped. The bytecode verifier enforces
            that before a script runs, and the vault adds the economic checks on top.
          </Question>
        </div>
      </div>
    </section>
  );
}

const links = {
  Product: [
    ["/app/", "Autopilot"],
    ["/app/?wallet&native", "Native Market"],
    ["/app/#execution", "Verify a swap"],
  ],
  Build: [
    ["https://github.com/junhoyeo/ranvier/tree/feat/ranvier-autopilot", "Source"],
    ["https://github.com/junhoyeo/ranvier/blob/feat/ranvier-autopilot/tools/autopilot/NATIVE_MARKET.md", "Developer guide"],
  ],
  About: [
    ["/checkpoint1", "Deck"],
    ["/classic/", "Classic site"],
  ],
};

export function Footer() {
  return (
    <footer id="footer" className="bg-navy-950 text-white">
      <div className="mx-auto max-w-7xl px-4 pt-20 pb-16 sm:px-6 lg:px-8">
        <div className="grid gap-x-12 gap-y-12 lg:grid-cols-[5fr_7fr]">
          <div className="flex min-w-0 flex-col gap-y-6">
            <Brand />
            <pre className="overflow-x-auto font-mono text-[0.75rem]/5 text-white/55 sm:text-sm/5" aria-hidden="true">
              {`limit | 100 tUSDC
order |  80 tUSDC  ok
order | 250 tUSDC  E_TRADE_CAP
send  |  any       E_OUTBOUND_TRANSFER`}
            </pre>
          </div>
          <div className="grid grid-cols-2 gap-x-12 gap-y-10 sm:grid-cols-3">
            {Object.entries(links).map(([group, items]) => (
              <div key={group}>
                <p className="font-mono text-sm tracking-wide text-white/50 uppercase">//{group}</p>
                <ul role="list" className="mt-4 grid gap-y-3 text-base font-normal sm:text-sm">
                  {items.map(([href, label]) => (
                    <li key={href}><a href={href} className="text-white/80 hover:text-white">{label}</a></li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
        <p className="mt-16 max-w-[80ch] border-t border-white/10 pt-8 text-sm text-pretty text-white/50">
          Ranvier is a research prototype. It has not been externally audited, and every figure on this page comes from
          test assets on local or private chains.
        </p>
      </div>
    </footer>
  );
}
