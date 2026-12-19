// SPDX-License-Identifier: AGPL-3.0-or-later
const title = "Ranvier Autopilot: Recurring buys with a limit you control";

export const metadata = {
  metadataBase: new URL("https://ranvier-network.vercel.app"),
  title,
  description:
    "Schedule recurring buys with Ranvier Autopilot. Set a spending limit, test a blocked order and verify a trade. Explore the Move ecosystem for Bittensor.",
  openGraph: {
    title,
    description:
      "Give your trading agent a budget, keep your keys and check every swap. Try the demo without connecting a wallet.",
    type: "website",
    images: ["/assets/3d/limit-share.png"],
  },
  icons: { icon: { url: "/assets/ranvier-ink.svg", type: "image/svg+xml" } },
};

export const viewport = { themeColor: "#f4f3ef" };

export default function ClassicLayout({ children }) {
  return (
    <html lang="en">
      <head>
        <link
          rel="preload"
          href="/assets/fonts/Geist.woff2"
          as="font"
          type="font/woff2"
          crossOrigin="anonymous"
        />
        <link rel="stylesheet" href="/styles.css" />
      </head>
      <body>{children}</body>
    </html>
  );
}
