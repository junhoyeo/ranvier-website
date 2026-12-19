// SPDX-License-Identifier: AGPL-3.0-or-later
"use client";

import { useEffect, useRef, useState } from "react";
import { Brand } from "./components";

const sections = [
  ["#agents", "Agents"],
  ["#mandate", "Autopilot"],
  ["#features", "Network"],
  ["#faq", "FAQ"],
];

export function Header() {
  const menu = useRef(null);
  const [expanded, setExpanded] = useState(false);

  function openMenu() {
    menu.current.showModal();
    setExpanded(true);
  }

  function closeMenu() {
    menu.current.close();
    setExpanded(false);
  }

  useEffect(() => {
    // Old bookmarks used the homepage for sections that now live on the classic site.
    function followClassicLink() {
      if (/^#(playground|how|demo|ecosystem|autopilot|market|payments|lending|network|bittensor|how-it-works|results|build|roadmap)$/.test(location.hash))
        location.replace("/classic/" + location.hash);
    }
    followClassicLink();
    window.addEventListener("hashchange", followClassicLink);
    return () => window.removeEventListener("hashchange", followClassicLink);
  }, []);

  useEffect(() => {
    const desktop = matchMedia("(min-width: 64rem)");
    function closeOnDesktop() {
      if (desktop.matches) closeMenu();
    }
    desktop.addEventListener("change", closeOnDesktop);
    return () => desktop.removeEventListener("change", closeOnDesktop);
  }, []);

  return (
    <header className="absolute inset-x-0 top-0 z-30">
      <div className="mx-auto flex h-20 max-w-7xl items-center gap-x-6 px-4 sm:px-6 lg:px-8">
        <div className="flex flex-1 items-center">
          <Brand />
        </div>
        <nav aria-label="Main" className="flex items-center gap-x-8 text-sm text-white/75 max-lg:hidden">
          {sections.map(([href, label]) => (
            <a key={href} href={href} className="hover:text-white">{label}</a>
          ))}
        </nav>
        <div className="flex flex-1 items-center justify-end gap-x-3">
          <a
            href="/classic/"
            className="rounded-md px-3 py-2 text-sm text-white/75 hover:text-white max-sm:hidden"
          >
            Classic site
          </a>
          <a
            href="/app/"
            className="rounded-md bg-white/10 px-3 py-2 text-sm font-medium text-white inset-ring inset-ring-white/20 hover:bg-white/15 max-lg:hidden"
          >
            Launch app
          </a>
          <button
            type="button"
            id="menu-open"
            className="relative -m-2 rounded-md p-2 text-white lg:hidden"
            aria-controls="mobile-menu"
            aria-expanded={expanded}
            onClick={openMenu}
          >
            <span className="sr-only">Open main menu</span>
            <svg viewBox="0 0 24 24" fill="none" strokeWidth="1.5" className="size-6 shrink-0 stroke-current" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 6.75h16.5M3.75 12h16.5m-16.5 5.25h16.5" />
            </svg>
            <span className="absolute top-1/2 left-1/2 size-[max(100%,3rem)] -translate-1/2 pointer-fine:hidden" aria-hidden="true"></span>
          </button>
        </div>
      </div>
      <dialog
        ref={menu}
        onClose={() => setExpanded(false)}
        id="mobile-menu"
        className="m-0 size-full max-h-none max-w-none bg-navy-950 p-0 text-white backdrop:bg-transparent lg:hidden"
        aria-label="Main menu"
      >
        <div className="flex h-20 items-center justify-between px-4 sm:px-6">
          <Brand onClick={closeMenu} />
          <button type="button" id="menu-close" className="relative -m-2 rounded-md p-2" onClick={closeMenu}>
            <span className="sr-only">Close menu</span>
            <svg viewBox="0 0 24 24" fill="none" strokeWidth="1.5" className="size-6 shrink-0 stroke-current" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
            </svg>
            <span className="absolute top-1/2 left-1/2 size-[max(100%,3rem)] -translate-1/2 pointer-fine:hidden" aria-hidden="true"></span>
          </button>
        </div>
        <nav aria-label="Mobile" className="grid gap-y-1 px-4 pt-6 text-2xl font-light tracking-tight sm:px-6">
          {sections.map(([href, label]) => (
            <a key={href} href={href} onClick={closeMenu} className="border-b border-white/10 py-4">{label}</a>
          ))}
          <a href="/classic/" onClick={closeMenu} className="border-b border-white/10 py-4">Classic site</a>
          <a href="/app/" onClick={closeMenu} className="py-4">Launch app</a>
        </nav>
      </dialog>
    </header>
  );
}

export function StickyActions() {
  const [shown, setShown] = useState(false);

  useEffect(() => {
    const hero = document.getElementById("hero");
    const footer = document.getElementById("footer");
    let pastHero = false;
    let atFooter = false;
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.target === hero) pastHero = !entry.isIntersecting;
        if (entry.target === footer) atFooter = entry.isIntersecting;
      }
      setShown(pastHero && !atFooter);
    });
    observer.observe(hero);
    observer.observe(footer);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      data-shown={shown ? "" : undefined}
      inert={!shown}
      id="cta-bar"
      className="pointer-events-none fixed inset-x-0 bottom-0 z-20 translate-y-full px-4 pb-4 transition-transform duration-300 data-shown:pointer-events-auto data-shown:translate-y-0 sm:px-6 lg:px-8"
    >
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-x-4 rounded-xl bg-zinc-900/90 py-3 pr-3 pl-5 text-white ring-1 ring-white/10 backdrop-blur">
        <p className="flex min-w-0 items-center gap-x-3 font-mono text-sm tracking-wide uppercase">
          <img src="/assets/ranvier.svg" alt="" className="h-4 w-auto shrink-0" width="24" height="16" />
          <span className="truncate max-sm:hidden">Ranvier network</span>
        </p>
        <div className="flex shrink-0 items-center gap-x-2">
          <a href="#mandate" className="rounded-md px-3 py-2 text-sm text-white/80 hover:text-white">Test a mandate</a>
          <a href="/app/" className="rounded-md bg-white/10 px-3 py-2 text-sm font-medium text-white hover:bg-white/20">Launch app</a>
        </div>
      </div>
    </div>
  );
}
