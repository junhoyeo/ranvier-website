// SPDX-License-Identifier: AGPL-3.0-or-later
"use client";

import { useEffect, useState } from "react";
import { registerSignIn } from "../../../../site/app/sign-in.js";
import WalletSignIn from "./WalletSignIn";
import { registerPoolView } from "../../../../site/app/pool-view.js";
import PoolWorkspace from "./PoolWorkspace";

// These controllers own different receipt formats and must never run together.
// Each import is evaluated once per document, including in React Strict Mode.
export default function WalletRuntime() {
  const [failed, setFailed] = useState(false);
  const [login, setLogin] = useState(null);
  const [pool, setPool] = useState(null);
  useEffect(() => {
    const unregister = registerSignIn(setLogin);
    const detachPools = registerPoolView(setPool);
    const dialog = document.getElementById("dialog");
    const clear = () => setLogin(value => value?.form.isConnected && dialog.open ? value : null);
    dialog.addEventListener("close", clear);
    const observer = new MutationObserver(clear);
    observer.observe(document.getElementById("sheet"), { childList: true });
    const native = new URL(window.location.href).searchParams.has("native");
    const controller = native ? import("../../../../site/app/native.js") : import("../../../../site/app/app.js");
    controller.catch(error => {
      console.error("Unable to open dashboard", error);
      setFailed(true);
    });
    return () => {
      observer.disconnect();
      dialog.removeEventListener("close", clear);
      unregister();
      detachPools();
    };
  }, []);

  if (!failed) return <>
    {pool && <PoolWorkspace key={pool.owner || "guest"} {...pool} />}
    {login && <WalletSignIn {...login} />}
  </>;
  const ko = document.documentElement.lang === "ko";
  return <div className="content" role="alert">
    <p>{ko ? "앱을 불러오지 못했습니다." : "The app could not load."}</p>
    <button className="button secondary" onClick={() => location.reload()}>{ko ? "다시 시도" : "Reload"}</button>
  </div>;
}
