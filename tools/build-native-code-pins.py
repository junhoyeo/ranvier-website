#!/usr/bin/env python3
# SPDX-License-Identifier: AGPL-3.0-or-later
"""Generate compact bytecode pins for the RVNM escrow browser verifier.

The pinned code comes from the current checked-in Foundry artifacts. A clean,
temporary compiler run supplies immutable names and proves the artifact layout
has not drifted before we publish its normalized hash and offsets.
"""

import argparse
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import tempfile


WEBSITE = Path(__file__).resolve().parents[1]
DEFAULT_CORE = WEBSITE.parent / "ranvier"
CONTRACTS = {
    "strategy": ("NativeStrategy.sol", "NativeStrategy", "src/NativeStrategy.sol"),
    "token": ("NativeStrategyTestToken.sol", "NativeStrategyTestToken", "src/NativeStrategyTestToken.sol"),
    "verifier": ("SP1VerifierGroth16.sol", "SP1Verifier", "upstream/src/v6.1.0/SP1VerifierGroth16.sol"),
}
CHECKED_NAMES = {
    "NativeStrategy": {
        "90": "verifier", "92": "programKey", "94": "instance", "96": "genesisRoot", "98": "genesisVersion",
        "100": "maker", "102": "operator", "105": "usdcToken", "108": "btcToken",
        "110": "verifierCodehash", "112": "inactivityDelay",
    },
    "NativeStrategyTestToken": {"3526": "decimals", "3528": "totalSupply"},
    "SP1Verifier": {},
}


def artifact(out: Path, filename: str, contract: str) -> dict:
    return json.loads((out / filename / f"{contract}.json").read_text())


def names_from_artifact(value: dict) -> dict[str, str]:
    result = {}
    for node in value["ast"]["nodes"]:
        if node.get("nodeType") != "ContractDefinition":
            continue
        for member in node.get("nodes", []):
            if member.get("stateVariable") and member.get("mutability") == "immutable":
                result[str(member["id"])] = member["name"]
    return result


def names_from_clean(out: Path) -> dict[str, dict[str, str]]:
    result = {}
    for filename, contract, _ in CONTRACTS.values():
        value = artifact(out, filename, contract)
        result[contract] = names_from_artifact(value)
    return result


def normalize(value: dict, names: dict[str, str]) -> tuple[bytes, dict[str, list[int]]]:
    deployed = bytes.fromhex(value["deployedBytecode"]["object"].removeprefix("0x"))
    clean = bytearray(deployed)
    immutable = {}
    for identifier, locations in value["deployedBytecode"].get("immutableReferences", {}).items():
        name = names.get(identifier)
        if not name:
            raise ValueError(f"Could not resolve immutable AST ID {identifier}")
        offsets = []
        for location in locations:
            start, width = location["start"], location["length"]
            if width != 32 or not 0 <= start <= len(clean) - width:
                raise ValueError(f"Invalid immutable location for {name}")
            clean[start : start + width] = bytes(32)
            offsets.append(start)
        immutable[name] = offsets
    return bytes(clean), dict(sorted(immutable.items()))


def clean_artifacts(core: Path, root: Path) -> Path:
    source = core / "contracts/tao-proof"
    clean = root / "tao-proof"
    shutil.copytree(source, clean, ignore=shutil.ignore_patterns("out", "cache", "broadcast"))
    out = root / "out"
    subprocess.run(
        [
            "forge", "build", "--offline", "--ast", "-q", "--out", out,
            "--cache-path", root / "cache", *(source for _, _, source in CONTRACTS.values()),
        ],
        cwd=clean,
        check=True,
        timeout=180,
    )
    return out


def build(core: Path) -> dict:
    checked = core / "contracts/tao-proof/out"
    if not checked.is_dir():
        raise ValueError(f"Missing current Foundry artifacts: {checked}")
    with tempfile.TemporaryDirectory(prefix="ranvier-native-code-") as temporary:
        clean_out = clean_artifacts(core, Path(temporary))
        names = names_from_clean(clean_out)
        pins = {}
        for role, (filename, contract, _) in CONTRACTS.items():
            checked_value = artifact(checked, filename, contract)
            clean_value = artifact(clean_out, filename, contract)
            checked_runtime, checked_offsets = normalize(checked_value, CHECKED_NAMES[contract])
            clean_runtime, clean_offsets = normalize(clean_value, names[contract])
            if checked_runtime != clean_runtime or checked_offsets != clean_offsets:
                raise ValueError(f"Current {role} artifact differs from a clean compiler output")
            pins[role] = {
                "size": len(checked_runtime),
                "sha256": hashlib.sha256(checked_runtime).hexdigest(),
                "immutables": checked_offsets,
            }
        verifier_runtime = bytes.fromhex(artifact(checked, "SP1VerifierGroth16.sol", "SP1Verifier")["deployedBytecode"]["object"].removeprefix("0x"))
        pins["verifier"]["keccak256"] = subprocess.check_output(
            ["cast", "keccak", "0x" + verifier_runtime.hex()], text=True
        ).strip().lower()
        return pins


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--core", type=Path, default=DEFAULT_CORE)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    pins = json.dumps(build(args.core.resolve()), sort_keys=True, separators=(",", ":"))
    args.output.write_text(
        "// SPDX-License-Identifier: AGPL-3.0-or-later\n"
        "// Generated by tools/build-native-code-pins.py; do not edit.\n"
        f"export const NATIVE_CODE_PINS = Object.freeze({pins});\n"
    )


if __name__ == "__main__":
    main()
