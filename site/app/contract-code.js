// SPDX-License-Identifier: AGPL-3.0-or-later
// Offline authentication of the private Autopilot contract runtimes.
// The only fetched input is the pinned, site-hosted compiler template archive.
import { loadArchive } from "./sample.js";

const TEMPLATE_URL = "/app/chain/templates.json";
const TEMPLATE_SHA256 = "f76193196d7744093f754c376d9c7a1c567cd1aa189dd3acd8776d1859f8b6a7";
const HEX = /^(?:0x)?[0-9a-f]+$/i;
const ADDRESS = /^0x[0-9a-f]{40}$/i;
const BYTES32 = /^0x[0-9a-f]{64}$/i;
const HASH = /^[0-9a-f]{64}$/i;
const ROLES = ["registry", "verifier", "market"];
const REQUIRED = {
  registry: ["verifier"],
  verifier: [],
  market: ["agent", "board", "kind", "operator", "owner", "vaultId"],
};

const fail = (message) => {
  throw new Error(`Contract code verification: ${message}`);
};

function bytes(value, name, size) {
  if (typeof value !== "string" || !HEX.test(value)) fail(`${name} must be hexadecimal`);
  const hex = value.slice(value.startsWith("0x") ? 2 : 0);
  if (hex.length % 2 || (size !== undefined && hex.length !== size * 2)) fail(`${name} has the wrong size`);
  return Uint8Array.from(hex.match(/../g), (pair) => Number.parseInt(pair, 16));
}

function address(value, name) {
  if (typeof value !== "string" || !ADDRESS.test(value)) fail(`${name} must be an EVM address`);
  return bytes(value, name, 20);
}

function bytes32(value, name) {
  if (typeof value !== "string" || !BYTES32.test(value)) fail(`${name} must be bytes32`);
  return bytes(value, name, 32);
}

function word(value) {
  if (!(value instanceof Uint8Array) || value.length > 32) fail("invalid immutable word");
  const result = new Uint8Array(32);
  result.set(value, 32 - value.length);
  return result;
}

function uint256(value, name) {
  if (!Number.isSafeInteger(value) || value < 0) fail(`${name} must be a safe unsigned integer`);
  const result = new Uint8Array(32);
  let remaining = BigInt(value);
  for (let index = 31; index >= 0; index--) {
    result[index] = Number(remaining & 0xffn);
    remaining >>= 8n;
  }
  return result;
}

function hex(bytesValue) {
  return Array.from(bytesValue, (value) => value.toString(16).padStart(2, "0")).join("");
}

async function sha256(value) {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", value));
}

function object(value, name) {
  if (!value || typeof value !== "object" || Array.isArray(value)) fail(`${name} must be an object`);
  return value;
}

function validatedTemplates(archive) {
  const root = object(archive, "template archive");
  if (root.schema !== "ranvier-autopilot-runtime-templates-v1") fail("unsupported template archive");
  const templates = object(root.templates, "template archive templates");
  address(root.operator, "template operator");
  for (const role of ROLES) {
    const template = object(templates[role], `${role} template`);
    const groups = object(template.immutables, `${role} immutable offsets`);
    const actual = Object.keys(groups).sort();
    const expected = [...REQUIRED[role]].sort();
    if (actual.length !== expected.length || actual.some((name, index) => name !== expected[index]))
      fail(`${role} immutable declarations differ from the trusted contract`);
    const runtimeLength = bytes(template.runtime, `${role} runtime`).length;
    for (const name of expected) {
      if (!Array.isArray(groups[name]) || !groups[name].length)
        fail(`${role}.${name} has no immutable offsets`);
      for (const range of groups[name]) {
        if (!Array.isArray(range) || range.length !== 2 || !Number.isInteger(range[0]) || range[1] !== 32)
          fail(`${role}.${name} has an invalid immutable offset`);
        if (range[0] < 0 || range[0] + range[1] > runtimeLength) fail(`${role}.${name} is outside runtime`);
      }
    }
  }
  return root;
}

function addresses(trade) {
  const receipt = object(trade.privateReceipt, "private receipt");
  const settlement = object(trade.privateSettlement, "private settlement");
  const result = {
    registry: address(receipt.registry, "private receipt registry"),
    verifier: address(receipt.verifier, "private receipt verifier"),
    market: address(settlement.market, "private settlement market"),
  };
  if (receipt.registry.toLowerCase() !== settlement.registry?.toLowerCase())
    fail("registry differs between receipt and settlement");
  return result;
}

async function immutableValues(trade, kind, operator) {
  if (!["policy", "execution"].includes(kind)) fail("unknown proof kind");
  const before = object(object(trade.event, "event").before, "event before");
  const contractAddresses = addresses(trade);
  const owner = address(before.owner, "event owner");
  const agent = bytes32(before.agent, "event agent");
  const instance = bytes32(before.instance, "event instance");
  const publicValues = bytes(trade.publicValues, "public values");
  const vaultId =
    kind === "policy"
      ? await sha256(new Uint8Array([...instance, ...owner]))
      : (() => {
          if (publicValues.length !== 282) fail("execution public values must be 282 bytes");
          return publicValues.slice(142, 174);
        })();
  return {
    registry: { verifier: word(contractAddresses.verifier) },
    verifier: {},
    market: {
      board: word(contractAddresses.registry),
      vaultId,
      owner: word(owner),
      agent,
      kind: uint256(kind === "policy" ? 1 : 2, "kind"),
      operator: word(address(operator, "template operator")),
    },
  };
}

function reconstruct(template, values, role) {
  const runtime = bytes(template.runtime, `${role} runtime`);
  for (const [name, ranges] of Object.entries(template.immutables)) {
    const value = values[name];
    if (!(value instanceof Uint8Array) || value.length !== 32) fail(`missing ${role}.${name} immutable`);
    for (const [start] of ranges) runtime.set(value, start);
  }
  return runtime;
}

/**
 * Verify all contract runtime identities for a recorded Autopilot trade.
 * This performs no RPC or chain calls: it reconstructs code from pinned local
 * templates and public, signed receipt metadata only.
 */
export async function checkContracts(trade, kind) {
  object(trade, "trade");
  const finality = object(trade.privateFinality, "private finality");
  const proof = object(finality.marketProof, "market proof");
  const expected = object(proof.codeSha256, "market proof code hashes");
  for (const role of ROLES) {
    if (typeof expected[role] !== "string" || !HASH.test(expected[role])) fail(`invalid ${role} code hash`);
  }

  const templates = validatedTemplates(await loadArchive(TEMPLATE_URL, TEMPLATE_SHA256));
  const values = await immutableValues(trade, kind, templates.operator);
  const hashes = {};
  for (const role of ROLES) {
    hashes[role] = hex(await sha256(reconstruct(templates.templates[role], values[role], role)));
    if (hashes[role] !== expected[role].toLowerCase()) throw new Error("Receipt mismatch");
  }
  return { verified: true, kind, hashes };
}
