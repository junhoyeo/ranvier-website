// SPDX-License-Identifier: AGPL-3.0-or-later
"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { readNetwork, signIn } from "../../../../site/app/sign-in.js";

const networks = new Map([
  [1n, "Ethereum Mainnet"], [10n, "Optimism"], [56n, "BNB Smart Chain"], [137n, "Polygon"],
  [8453n, "Base"], [42161n, "Arbitrum One"], [43114n, "Avalanche"], [11155111n, "Sepolia"],
  [31337n, "Anvil"], [84532n, "Base Sepolia"], [421614n, "Arbitrum Sepolia"],
]);

function describe(error, stage, L) {
  const code = error?.code;
  if (code === "missing-wallet") return L(
    "No wallet detected. Open this link in the MetaMask mobile browser or enable a browser wallet.",
    "지갑을 찾지 못했습니다. 메타마스크 앱의 브라우저에서 이 링크를 열거나 브라우저 지갑을 활성화하세요.");
  if (code === "wallet-changed") return L("Your account or network changed. Sign in again.",
    "계정이나 네트워크가 바뀌었습니다. 다시 로그인하세요.");
  if (code === "switch-required") return L("Switch to Ethereum to sign in.", "로그인하려면 이더리움으로 전환하세요.");
  if (code === "switch-unconfirmed") return L("Your wallet is still on another network. Select Ethereum Mainnet and try again.",
    "아직 다른 네트워크에 연결되어 있습니다. 지갑에서 Ethereum Mainnet을 선택하고 다시 시도하세요.");
  if (code === 4001) return stage === "switching"
    ? L("Network switch canceled. You can retry or use the demo.", "네트워크 전환을 취소했습니다. 다시 시도하거나 데모를 이용하세요.")
    : L("Sign-in canceled. Try again when you are ready.", "로그인을 취소했습니다. 준비되면 다시 시도하세요.");
  if (code === -32002) return L("A request is already pending. Open your wallet and respond to it first.",
    "지갑에 대기 중인 요청이 있습니다. 지갑을 열어 먼저 응답하세요.");
  if (stage === "switching") return L("Select Ethereum Mainnet manually in your wallet, then return here.",
    "지갑에서 Ethereum Mainnet을 직접 선택한 뒤 돌아오세요.");
  if (code === "local-gateway") return error.message;
  if (code === 4900 || code === 4901) return L("Wallet disconnected. Reconnect and try again.", "지갑 연결이 끊겼습니다. 다시 연결하세요.");
  if (code === 4200 || code === -32601) return L("Use a wallet that supports Ethereum message signing.",
    "이더리움 메시지 서명을 지원하는 지갑을 사용하세요.");
  if (stage === "opening" || stage === "challenge") return L("Could not open your account. Check the connection and try again.",
    "계좌를 열 수 없습니다. 연결 상태를 확인하고 다시 시도하세요.");
  return L("Could not connect. Unlock your wallet and try again.", "연결하지 못했습니다. 지갑 잠금을 풀고 다시 시도하세요.");
}

export default function WalletSignIn({ form, ko, hosted, endpoint, RuntimeClass, onSession }) {
  const L = (en, kr) => ko ? kr : en;
  const [network, setNetwork] = useState(null);
  const [stage, setStage] = useState("");
  const [issue, setIssue] = useState(null);
  const [watch, setWatch] = useState(hosted);
  const active = useRef(false);
  const wrong = network != null && network !== 1n;
  const name = networks.get(network) ?? L("Network ", "네트워크 ") + network;
  const recheck = issue?.pending || (wrong && issue?.manual);
  const steps = {
    gateway: L("Checking the local engine...", "로컬 엔진 확인 중..."),
    connecting: L("Connect your account in the wallet.", "지갑에서 계정 연결을 승인하세요."),
    switching: L("Approve the switch to Ethereum in your wallet.", "지갑에서 이더리움 전환을 승인하세요."),
    challenge: L("Preparing the sign-in message...", "로그인 메시지 준비 중..."),
    signing: L("Confirm the sign-in message in your wallet.", "지갑에서 로그인 메시지를 확인하세요."),
    opening: L("Opening your account...", "계좌를 여는 중입니다."),
  };

  // Read-only network updates. Never start a login in response to a wallet event.
  useEffect(() => {
    if (!watch) return;
    let provider, ticket = 0;
    async function refresh() {
      if (active.current) return;
      if (provider !== window.ethereum) {
        provider?.removeListener?.("chainChanged", refresh);
        provider = window.ethereum;
        provider?.on?.("chainChanged", refresh);
      }
      const id = ++ticket;
      const next = provider?.request ? await readNetwork(provider).catch(() => null) : null;
      if (ticket !== id || active.current) return;
      setNetwork(next);
      if (!provider?.request) setIssue({ code: "missing-wallet" });
      else setIssue(prev => prev?.network !== next || prev?.code === "missing-wallet" ? null : prev);
    }
    window.addEventListener("focus", refresh);
    window.addEventListener("ethereum#initialized", refresh);
    refresh();
    return () => {
      ticket++;
      window.removeEventListener("focus", refresh);
      window.removeEventListener("ethereum#initialized", refresh);
      provider?.removeListener?.("chainChanged", refresh);
    };
  }, [watch]);

  async function submit(event) {
    event.preventDefault();
    event.stopPropagation();
    if (active.current) return;
    const dialog = form.closest("dialog");
    const cancelled = () => !form.isConnected || !dialog?.open;
    if (cancelled()) return;
    const input = form.elements.endpoint;
    let step;
    const progress = value => { step = value; setStage(value); };
    active.current = true;
    if (input) input.readOnly = true;
    try {
      if (recheck || issue?.code === "missing-wallet") {
        const wallet = window.ethereum;
        if (!wallet?.request) return;
        const next = await readNetwork(wallet);
        setNetwork(next);
        if (!(wrong && issue?.manual && next !== 1n)) setIssue(null);
        return;
      }
      setIssue(null);
      progress("gateway");
      const session = await signIn(endpoint(), { RuntimeClass, cancelled, progress, allowSwitch: wrong });
      if (cancelled()) return void session.logout().catch(() => {});
      onSession(session);
    } catch (error) {
      if (cancelled()) return;
      let current = network;
      if (step !== "gateway" || hosted) {
        current = await readNetwork(window.ethereum).catch(() => null);
        setNetwork(current);
        setWatch(true);
      }
      setIssue({
        code: error.code, message: error.message, stage: step, network: current,
        pending: error.code === -32002,
        manual: step === "switching" && [4200, 4902, -32601].includes(error.code),
      });
    } finally {
      active.current = false;
      if (input) input.readOnly = false;
      setStage("");
    }
  }

  // Both controllers place the same sign-in panel in their own gateway form.
  useLayoutEffect(() => {
    function reset() { setIssue(null); }
    form.addEventListener("profilechange", reset);
    form.addEventListener("submit", submit);
    return () => {
      form.removeEventListener("submit", submit);
      form.removeEventListener("profilechange", reset);
    };
  });

  const label = stage ? L("Waiting for wallet...", "지갑 응답 대기 중...")
    : recheck ? L("Check network", "네트워크 다시 확인")
    : wrong ? L("Switch to Ethereum and sign in", "이더리움으로 전환하고 로그인")
    : issue?.code === "missing-wallet" ? L("Check for wallet", "지갑 다시 확인")
    : L("Sign in with wallet", "지갑으로 로그인");

  return createPortal(<>
    <div id="wallet-network" aria-live="polite">
      <svg width="32" height="32" viewBox="0 0 32 32" aria-hidden="true">
        <circle cx="16" cy="16" r="16" fill="#566cd6" />
        <path fill="#fff" d="M16 4 9 16l7 4 7-4ZM9 17.5 16 28l7-10.5-7 4Z" />
        <path fill="#273880" opacity=".4" d="M16 4v16l7-4Zm0 17.5V28l7-10.5Z" />
      </svg>
      <div>
        <small>{wrong ? L(`Connected to ${name}`, `현재 네트워크: ${name}`) : L("Signing network", "서명 네트워크")}</small>
        <strong>{wrong ? L("Sign on Ethereum Mainnet", "서명 네트워크: Ethereum Mainnet") : "Ethereum Mainnet"}</strong>
      </div>
      {network === 1n && <span data-network-state="ready">{L("Ready", "준비 완료")}</span>}
    </div>
    <div id="login-status" role="status" aria-live="polite">
      {stage ? steps[stage] : issue ? describe(issue, issue.stage, L) : ""}
    </div>
    <button type="submit" className="button primary" disabled={!!stage} aria-describedby="wallet-network login-status">{label}</button>
    {wrong && <details id="wallet-help" open={issue?.manual || undefined}>
      <summary>{L("Switch manually in MetaMask", "메타마스크에서 직접 전환하는 방법")}</summary>
      <p>{L("Open MetaMask and select the icon for this site at the top right. Choose the current network, then Ethereum Mainnet. Return here to sign in.",
        "메타마스크 오른쪽 위에서 이 사이트 아이콘을 누르세요. 현재 네트워크를 누르고 Ethereum Mainnet을 선택한 뒤 여기서 로그인하세요.")}</p>
    </details>}
  </>, form.querySelector("[data-wallet-controls]"));
}
