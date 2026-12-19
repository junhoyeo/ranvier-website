// SPDX-License-Identifier: AGPL-3.0-or-later
export default function Dashboard() {
  return (
    <>
      <section id="strategy" className="panel" hidden />
      <div id="hero" hidden>
        <VaultActions />
        <Balances />
      </div>
      <section id="lending-summary" className="panel" hidden />
      <div className="dashboard" hidden>
        <Mandate />
        <RecentActivity />
      </div>
    </>
  );
}

function VaultActions() {
  return (
    <>
      <div className="hero-actions">
        <button className="button primary" id="run" />
        <button className="button secondary" id="plan" hidden />
        <button className="button secondary" id="edit" />
        <button className="button secondary" id="attack" />
        <button className="text-button" id="reset" />
      </div>
      <p id="plan-status" role="status" hidden />
      <section id="reserve-panel" className="result" hidden aria-live="polite" />
      <section id="result" className="result" hidden aria-live="polite" />
    </>
  );
}

function Balances() {
  return (
    <div className="balances">
      <section className="panel balance">
        <div className="balance-head">
          <h2 id="balance-label">Vault balance</h2>
          <div id="total" className="sensitive" />
        </div>
        <div id="trend" hidden />
        <div id="allocation" hidden />
      </section>
      <section id="holdings-card" className="panel">
        <div className="panel-title">
          <h2 data-ko="보유 자산">Holdings</h2>
          <button
            className="icon-button"
            id="allocation-toggle"
            data-icon="pie"
            aria-pressed="false"
            aria-label="Show allocation"
          />
        </div>
        <div id="holdings" />
        <div className="reference">
          <span data-ko="tBTC 기준가">tBTC reference price</span>
          <span id="reference-price" />
        </div>
      </section>
    </div>
  );
}

function Mandate() {
  return (
    <section id="mandate" className="panel mandate">
      <div className="mandate-card" aria-hidden="true">
        <div className="card-label">
          <img src="/assets/ranvier.svg" width="24" height="16" alt="" /> Autopilot
        </div>
        <svg id="engraving" viewBox="0 0 240 144" preserveAspectRatio="none" />
        <div className="card-route">tUSDC <span data-icon="arrow-right" /> tBTC</div>
      </div>
      <div className="mandate-body">
        <div className="panel-title">
          <h2 id="mandate-title">Agent mandate</h2>
          <div className="panel-actions" id="mandate-actions" />
        </div>
        <div className="terms">
          <div className="budget">
            <span id="budget-label">Budget left</span>
            <strong className="sensitive" id="budget" />
          </div>
          <dl className="facts" id="facts" />
        </div>
        <div className="meter" id="meter" role="meter" aria-valuemin="0" aria-valuemax="100" />
      </div>
    </section>
  );
}

function RecentActivity() {
  return (
    <section className="panel activity">
      <div className="panel-title">
        <h2 id="activity-title">Recent activity</h2>
        <button className="text-button" id="all" />
      </div>
      <div id="feed" className="feed" />
      <button id="proof-panel" className="proof-panel" hidden />
      <div className="audit" id="audit" />
    </section>
  );
}
