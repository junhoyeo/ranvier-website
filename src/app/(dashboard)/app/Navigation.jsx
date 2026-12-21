// SPDX-License-Identifier: AGPL-3.0-or-later
const tabs = [
  { id: "overview", icon: "home", label: "Overview", ko: "개요" },
  { id: "autopilot", icon: "agent", label: "Autopilot", ko: "자동 운용" },
  { id: "clmm", icon: "swap", label: "CLMM" },
  { id: "lending", icon: "vault", label: "Lending", ko: "예치" },
  { id: "activity", icon: "activity", label: "Activity", ko: "실행 기록" },
];

function HomeLink({ mobile = false }) {
  return (
    <a href="/" className={mobile ? "mobile-mark" : "wordmark"} aria-label="Ranvier home">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcSet="/assets/ranvier.svg" />
        <img src="/assets/ranvier-ink.svg" width={mobile ? 24 : 27} height={mobile ? 16 : 18} alt="" />
      </picture>
      {!mobile && "Ranvier"}
    </a>
  );
}

export function Sidebar() {
  return (
    <aside id="sidebar">
      <div className="brand-row">
        <HomeLink />
        <button id="hide-nav" className="icon-button" data-icon="x" aria-label="Close navigation" />
      </div>
      <button id="mode-button" aria-describedby="mode-detail">
        <span className="workspace-icon" data-icon="vault" />
        <span><span data-ko="내 작업 공간">Workspace</span><b>Demo</b></span>
        <span data-icon="chevron-down" />
      </button>
      <nav aria-label="Workspace">
        <div id="vault-nav">
          {tabs.map(({ id, icon, label, ko }) => (
            <a key={id} className="nav-item" data-tab={id} href={`?tab=${id}`} data-icon={icon} data-ko={ko}>
              {label}
            </a>
          ))}
        </div>
        <div id="proof-nav">
          <h2 data-ko="검증">Verification</h2>
          <button id="sample" className="nav-item" data-icon="file-check" data-ko="스왑 증명">Proven swap</button>
          <button id="import" className="nav-item" data-icon="receipt" data-ko="영수증 검증">Verify receipt</button>
          <button id="fundedSample" className="nav-item" data-icon="arrow-right" data-ko="입출금 예제">Funding example</button>
        </div>
      </nav>
      <div className="nav-bottom">
        <a id="other-market" className="nav-item" href="/app/?wallet&amp;native" data-icon="swap">Native Market</a>
        <a
          className="nav-item"
          href="https://github.com/junhoyeo/ranvier/tree/feat/ranvier-autopilot/tools/autopilot"
          target="_blank"
          rel="noreferrer"
          data-icon="book"
        >
          <span data-ko="개발자 문서">Documentation</span>
          <span data-icon="external" />
        </a>
      </div>
    </aside>
  );
}

export function Topbar() {
  return (
    <header className="topbar">
      <button
        id="nav-toggle"
        className="icon-button"
        aria-controls="sidebar"
        aria-expanded="false"
        data-icon="menu"
        aria-label="Open navigation"
      />
      <HomeLink mobile />
      <button id="search" className="search" data-icon="search" aria-keyshortcuts="Meta+k Control+k">
        <span data-ko="검색">Search</span>
        <kbd>Cmd K</kbd>
      </button>
      <div className="topbar-actions">
        <button id="privacy" className="icon-button" aria-pressed="false" aria-label="Hide balances" data-icon="eye" />
        <button id="language">한국어</button>
        <button className="button secondary" id="wallet">Connect wallet</button>
      </div>
    </header>
  );
}
