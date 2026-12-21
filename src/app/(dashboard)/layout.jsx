// SPDX-License-Identifier: AGPL-3.0-or-later
import { walletApi } from "../../../tools/wallet-api.mjs";

export const metadata = {
  metadataBase: new URL("https://ranvier-network.vercel.app"),
  title: "Ranvier",
  alternates: { canonical: "/app/" },
  icons: { icon: { url: "/assets/ranvier.svg", type: "image/svg+xml" } },
};

export const viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#000000" },
  ],
};

export default function DashboardLayout({ children }) {
  return (
    <html lang="en">
      <head>
        <meta name="ranvier-wallet-api" content={walletApi} />
        <link rel="preload" href="/assets/fonts/Geist.woff2" as="font" type="font/woff2" crossOrigin="anonymous" />
        <link rel="stylesheet" href="/app/styles.css" />
        <link rel="stylesheet" href="/app/sheets.css" />
        <link rel="stylesheet" href="/app/trend.css" />
        <link rel="stylesheet" href="/app/tabs.css" />
        <link rel="stylesheet" href="/app/clmm.css" />
        <link rel="stylesheet" href="/app/swap.css" />
        <link rel="stylesheet" href="/app/pool-insights.css" />
        <link rel="stylesheet" href="/app/liquidity.css" />
        <link rel="stylesheet" href="/app/lending.css" />
        <link rel="stylesheet" href="/app/activity.css" />
      </head>
      <body>{children}</body>
    </html>
  );
}
