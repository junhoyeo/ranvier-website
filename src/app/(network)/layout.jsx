// SPDX-License-Identifier: AGPL-3.0-or-later

const title = "Ranvier Network: Move execution for agents that move money";

export const metadata = {
  metadataBase: new URL("https://ranvier-network.vercel.app"),
  title,
  description: "Ranvier runs Move programs for Bittensor. Give an agent a signed mandate, let the vault enforce it and verify a proven swap in your browser.",
  openGraph: {
    title,
    description: "Sign a mandate, let the vault enforce it and verify a recorded trade. Try the test market without connecting a wallet.",
    type: "website",
    images: [{
      url: "/assets/3d/network-vector-share.png",
      alt: "Ranvier Network: a limit dial suspended inside three glass orbits.",
    }],
  },
  icons: { icon: { url: "/assets/ranvier-ink.svg", type: "image/svg+xml" } },
};

export const viewport = { width: "device-width", initialScale: 1, themeColor: "#060b33" };

export default function NetworkLayout({ children }) {
  return (
    <html lang="en" className="bg-navy-950 antialiased scheme-only-light" data-scroll-behavior="smooth">
      <head>
        <link rel="preload" href="/assets/fonts/Geist.woff2" as="font" type="font/woff2" crossOrigin="anonymous" />
        <link rel="preload" href="/assets/fonts/GoogleSansCode-Regular.woff2" as="font" type="font/woff2" crossOrigin="anonymous" />
        <link rel="stylesheet" href="/network/styles.css" />
      </head>
      <body className="font-sans text-zinc-950">{children}</body>
    </html>
  );
}
