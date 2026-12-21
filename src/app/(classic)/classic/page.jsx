// SPDX-License-Identifier: AGPL-3.0-or-later
import Architecture from "./Architecture";
import Simulator from "./Simulator";

export default function ClassicPage() {
  return (
    <>
      <a className="skip" href="#main">
        Skip to content
      </a>
      <header className="nav wrap">
        <a href="/" className="brand">
          <img src="/assets/ranvier-ink.svg" width="36" height="24" alt="" />
          Ranvier
        </a>
        <nav aria-label="Main">
          <a href="#playground">Autopilot</a>
          <a href="#ecosystem">Ecosystem</a>
          <a href="#network">Network</a>
          <a href="#build">Developers</a>
        </nav>
        <div className="nav-end">
          <a className="deck" href="/checkpoint1">
            Read the deck <span aria-hidden="true">↗</span>
          </a>
          <a className="button light" href="/app/">
            Launch app <span aria-hidden="true">↗</span>
          </a>
        </div>
      </header>
      <main id="main">
        <Simulator />
        <Ecosystem />
        <Network />
        <Developers />
      </main>
      <footer className="wrap">
        <a className="brand" href="/">
          <img src="/assets/ranvier-ink.svg" alt="" width="30" height="20" />
          Ranvier
        </a>
        <a href="#ecosystem">Ecosystem</a>
        <a href="/checkpoint1">
          Deck <span aria-hidden="true">↗</span>
        </a>
        <a href="#main">
          Back to top <span aria-hidden="true">↑</span>
        </a>
      </footer>
    </>
  );
}

function Ecosystem() {
  return (
    <section className="ecosystem wrap" id="ecosystem" aria-labelledby="eco-title">
      <div className="eco-title">
        <div>
          <div className="eyebrow">Ecosystem</div>
          <h2 id="eco-title">Built on Ranvier</h2>
          <p>
            Ranvier runs financial apps written in Move for Bittensor. The same runtime behind Autopilot can
            power exchanges, payment services and lending markets.
          </p>
          <a className="textlink" href="#build">
            Explore the developer guide <span aria-hidden="true">↓</span>
          </a>
        </div>
        <div className="ecosystem-map">
          <img
            className="map-art"
            src="/assets/3d/ecosystem.webp"
            width="1212"
            height="816"
            alt="Four application modules connected to the Ranvier execution layer."
          />
          <a href="#autopilot" className="port port-agent">
            Autopilot
          </a>
          <a href="#market" className="port port-market">
            Exchange
          </a>
          <a href="#payments" className="port port-payments">
            Payments
          </a>
          <a href="#lending" className="port port-lending">
            Lending
          </a>
        </div>
      </div>
      <div className="applications">
        <article id="autopilot">
          <span className="availability">Interactive demo</span>
          <h3>Autopilot</h3>
          <p>Schedule recurring buys, set a budget and see which orders your vault blocks.</p>
          <a className="textlink" href="/app/">
            Try the demo <span aria-hidden="true">↗</span>
          </a>
        </article>
        <article id="market">
          <span className="availability">Local market</span>
          <h3>Native Market</h3>
          <p>Swap tUSDC for tBTC. Two vaults can trade against one pool without sharing balances.</p>
          <a className="textlink" href="/app/?wallet&amp;native">
            Open Native Market <span aria-hidden="true">↗</span>
          </a>
        </article>
        <article id="payments">
          <span className="availability">Move example</span>
          <h3>Agent payments</h3>
          <p>Pay a service provider from a fixed allowance and track the remaining budget.</p>
          <a
            className="textlink"
            href="https://github.com/junhoyeo/ranvier/blob/feat/ranvier-autopilot/move/sources/payment_vault.move"
          >
            Read the module <span aria-hidden="true">↗</span>
          </a>
        </article>
        <article id="lending">
          <span className="availability">Local prototype</span>
          <h3>Lending</h3>
          <p>Supply assets to a test pool, then withdraw them to the same vault.</p>
          <a
            className="textlink"
            href="https://github.com/junhoyeo/ranvier/tree/feat/ranvier-autopilot/move-profiles/native-lending"
          >
            Run the example <span aria-hidden="true">↗</span>
          </a>
        </article>
      </div>
    </section>
  );
}

function Network() {
  return (
    <section className="network" id="network" aria-labelledby="stack-title">
      <div className="wrap">
        <div className="eyebrow" id="bittensor">
          Execution
        </div>
        <h2 id="stack-title">Inside a verified trade</h2>
        <Architecture />
        <a className="proof-strip" id="results" href="/app/#execution">
          <img src="/assets/3d/receipt.webp" alt="" width="291" height="320" />
          <div>
            <span className="availability">Private Subtensor receipt</span>
            <strong>
              100 tUSDC <span aria-hidden="true">→</span> 0.00124937 tBTC
            </strong>
          </div>
          <div className="checkpoint">
            <span>
              Settlement block <b>#786</b>
            </span>
            <span>
              Finality checkpoint <b>#1024</b>
            </span>
            <span>
              Move transaction <b>0x6dda…2cbc</b>
            </span>
          </div>
          <span className="textlink">
            Verify in browser <span aria-hidden="true">↗</span>
          </span>
        </a>
      </div>
    </section>
  );
}

function Developers() {
  return (
    <section className="closing wrap" id="build" aria-labelledby="build-title">
      <div id="roadmap">
        <div className="eyebrow">For developers</div>
        <h2 id="build-title">Build with Move</h2>
        <p>
          Run a market locally, connect a test wallet and write your own Move rules. Open deployment for
          independent teams is in development.
        </p>
        <div className="buttons">
          <a
            className="button primary"
            href="https://github.com/junhoyeo/ranvier/blob/feat/ranvier-autopilot/tools/autopilot/NATIVE_MARKET.md"
          >
            Read the guide <span aria-hidden="true">↗</span>
          </a>
          <a className="textlink" href="https://github.com/junhoyeo/ranvier/tree/feat/ranvier-autopilot">
            View source <span aria-hidden="true">↗</span>
          </a>
        </div>
      </div>
    </section>
  );
}
