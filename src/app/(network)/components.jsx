// SPDX-License-Identifier: AGPL-3.0-or-later

export function Brand({ onClick }) {
  return (
    <a href="/" aria-label="Homepage" className="flex items-center gap-x-2.5 text-white" onClick={onClick}>
      <img src="/assets/ranvier.svg" alt="" className="h-6 w-auto shrink-0" width="36" height="24" />
      <span className="text-xl font-medium tracking-tight">Ranvier</span>
    </a>
  );
}

export function SectionLabel({ children, dark = false }) {
  const accent = dark ? "text-signal" : "text-signal-ink";
  return (
    <p className={`font-mono text-sm tracking-wide uppercase ${dark ? "text-glass" : "text-zinc-500"}`}>
      <span className={accent}>{"{"}</span>{children}<span className={accent}>{"}"}</span>
    </p>
  );
}
