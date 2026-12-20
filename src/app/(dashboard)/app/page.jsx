// SPDX-License-Identifier: AGPL-3.0-or-later
import Dashboard from "./Dashboard";
import { Sidebar, Topbar } from "./Navigation";
import WalletRuntime from "./WalletRuntime";

export default function WalletPage() {
  return (
    <>
      <div id="app">
        <Sidebar />
        <div id="scrim" hidden />
        <main className="app-shell" id="overview">
          <Topbar />
          <div className="content">
            <div className="heading">
              <h1 id="page-title" tabIndex={-1}>Overview</h1>
              <span className="live" id="live" hidden />
              <span id="mobile-demo" data-ko="데모" hidden>Demo</span>
            </div>
            <p id="mode-detail" hidden />
            <div id="welcome" className="panel" hidden>
              <span data-icon="wallet" />
              <h2 data-ko="지갑을 연결해 금고를 열어보세요">Connect a wallet to open your vault</h2>
              <button className="button primary" data-target="wallet" data-ko="지갑 연결">Connect wallet</button>
            </div>
            <Dashboard />
            <section id="market-preview" className="panel" hidden />
            <div id="clmm-view" hidden>
              <div id="clmm-toolbar" />
              <div id="clmm-swap" hidden />
              <div id="pool-explorer" />
            </div>
            <div id="lending-view" hidden />
            <div id="activity-view" hidden />
            <footer><span id="notice" /></footer>
          </div>
        </main>
      </div>
      <dialog id="dialog" aria-labelledby="modal-title">
        <section className="sheet" id="sheet" />
      </dialog>
      <WalletRuntime />
    </>
  );
}
