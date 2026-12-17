# /// script
# requires-python = ">=3.11"
# dependencies = ["eth-account==0.13.7", "xxhash==3.6.0"]
# ///
# SPDX-License-Identifier: AGPL-3.0-or-later
"""Export clean Autopilot runtime templates for the offline website verifier.

The temporary Foundry directories are intentional: this tool must never rewrite
the core repository's checked-in artifacts, cache, or build information.
"""

import argparse
import hashlib
import json
from pathlib import Path
import sys


WEBSITE = Path(__file__).resolve().parents[1]
DEFAULT_CORE = WEBSITE.parent / "ranvier"
OUTPUT = WEBSITE / "site/app/chain/templates.json"


def build(core: Path) -> dict:
    tao = core / "contracts/tao-proof"
    if not (tao / "foundry.toml").is_file():
        raise ValueError(f"Not a tao-proof checkout: {tao}")
    sys.path[:0] = [str(core / "tools/autopilot"), str(core / "tools/recursive-integration")]
    from market_code import _compile
    from native_settlement import ALITH

    templates = {}
    for role, (artifact, groups) in _compile().items():
        deployed = artifact["deployedBytecode"]["object"]
        if not deployed or len(deployed.removeprefix("0x")) % 2:
            raise ValueError(f"Invalid deployed bytecode for {role}")
        templates[role] = {
            "runtime": "0x" + deployed.removeprefix("0x").lower(),
            "immutables": {
                name: [[start, width] for start, width in offsets] for name, offsets in groups.items()
            },
        }
    return {
        "schema": "ranvier-autopilot-runtime-templates-v1",
        "compilerInput": "clean-foundry-offline-ast",
        "operator": ALITH.address.lower(),
        "templates": templates,
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--core", type=Path, default=DEFAULT_CORE, help="Ranvier core checkout")
    parser.add_argument("--output", type=Path, default=OUTPUT, help="templates JSON output")
    args = parser.parse_args()
    payload = json.dumps(build(args.core.resolve()), sort_keys=True, separators=(",", ":")) + "\n"
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(payload)
    print(hashlib.sha256(payload.encode()).hexdigest())


if __name__ == "__main__":
    main()
