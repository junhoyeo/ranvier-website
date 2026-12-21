// SPDX-License-Identifier: AGPL-3.0-or-later
"use client";

import { useState } from "react";

const layers = [
  {
    title: "Move execution",
    icon: "shield",
    description:
      "An app sets the rules. For Autopilot, the vault checks the agent, order size and minimum amount out before a swap can change the balance.",
    href: "/app/#funded",
    link: "Follow a test trade from deposit to withdrawal",
  },
  {
    title: "Independent replay",
    icon: "agent",
    description:
      "In the local network, a miner runs signed transactions and a validator repeats the work from the same starting state. They compare the outputs to catch any disagreement.",
    href: "https://github.com/junhoyeo/ranvier/blob/feat/ranvier-autopilot/tools/autopilot/native_jobs.py",
    link: "See the replay code",
  },
  {
    title: "SP1 proofs",
    icon: "receipt",
    description:
      "A proof lets you check that a signed swap produced the recorded result. Verify a completed trade in your browser without connecting a wallet.",
    href: "/app/#execution",
    link: "Verify a Move swap",
  },
  {
    title: "Bittensor settlement",
    icon: "vault",
    description:
      "A settlement contract checks the proof before accepting a new balance. Inspect the transaction and finality record from a private Subtensor network.",
    href: "/app/#execution",
    link: "Inspect the settlement",
  },
];

export default function Architecture() {
  const [step, setStep] = useState(0);

  return (
    <div className="architecture" id="how-it-works" data-step={step}>
      <div className="exploded" aria-hidden="true">
        <img className="tier top" src="/assets/3d/top.webp" alt="" />
        <img className="tier mid" src="/assets/3d/mid.webp" alt="" />
        <img className="tier base" src="/assets/3d/base.webp" alt="" />
      </div>
      <div className="layers">
        {layers.map(({ title, icon, description, href, link }, index) => (
          <details
            key={icon}
            name="stack"
            open={step === index}
            onToggle={(event) => {
              if (event.currentTarget.open) setStep(index);
            }}
          >
            <summary>
              <img src={`/assets/3d/${icon}.webp`} alt="" />
              {title}
            </summary>
            <p>{description}</p>
            <a className="textlink" href={href}>
              {link} ↗
            </a>
          </details>
        ))}
      </div>
    </div>
  );
}
