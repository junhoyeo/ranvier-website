# /// script
# requires-python = ">=3.11"
# dependencies = ["eth-account==0.13.7", "xxhash==3.6.0"]
# ///
# SPDX-License-Identifier: AGPL-3.0-or-later
"""Rebuild the two public sample bundles using the core's wallet evidence exporter."""

import argparse
import hashlib
import json
from pathlib import Path
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]


def build(kind, output):
    from verify_archive import EVIDENCE, RUNTIME, expand, grandpa
    from browser_evidence import browser_evidence

    proof = EVIDENCE / ("private-finality" if kind == "policy" else "execution-finality")
    archive = proof / "verified-swap.json" if kind == "policy" else EVIDENCE / "verified-execution.json"
    history = json.loads((EVIDENCE / f"private-{kind}.json").read_text())
    if hashlib.sha256(archive.read_bytes()).hexdigest() != history["archiveSha256"]:
        raise ValueError("Wrong proof archive")
    finality = history["finality"]
    chain = (proof / "export.bin").read_bytes()
    if hashlib.sha256(chain).hexdigest() != finality["exportSha256"]:
        raise ValueError("Wrong checkpoint history")
    headers = grandpa.parse_export(chain)
    result = {
        "transaction": json.loads(archive.read_text())["txHash"],
        "kind": kind,
        "checkpoint": finality["checkpoint"],
    }
    if headers[-1]["hash"] != result["checkpoint"]:
        raise ValueError("Wrong checkpoint")
    witnesses = {role: json.loads((proof / f"{role}.json").read_text()) for role in ("state", "code")}
    with tempfile.TemporaryDirectory() as folder:
        runtime = RUNTIME.read_bytes()
        for name in ("registry", "market"):
            result[name + "BlockHash"] = finality[name]["blockHash"]
            result[name + "TxHash"] = finality[name]["transaction"]
            captured = expand(json.loads((proof / f"{name}.json").read_text()), runtime)
            (Path(folder) / f"{name}-capture.json").write_text(json.dumps(captured))
        bundle = browser_evidence(Path(folder), proof, headers, result, witnesses)
    if bundle is None:
        raise ValueError("Evidence exceeds the browser limit")
    encoded = (json.dumps(bundle, sort_keys=True, separators=(",", ":")) + "\n").encode()
    (output / f"{kind}.json").write_bytes(encoded)
    print(kind, len(encoded), hashlib.sha256(encoded).hexdigest())


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--core", type=Path, default=ROOT.parent / "ranvier")
    parser.add_argument("--output", type=Path, default=ROOT / "site/app/chain")
    args = parser.parse_args()
    sys.path.insert(0, str(args.core.resolve() / "tools/autopilot"))
    args.output.mkdir(exist_ok=True, parents=True)
    for profile in ("policy", "execution"):
        build(profile, args.output)
