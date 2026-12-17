// SPDX-License-Identifier: AGPL-3.0-or-later
// Native Market intentionally has an isolated renderer and validation profile.
// It shares the origin-bound sign-in protocol, but never interprets an RVNM receipt
// as one of the older RVAE policy/execution proofs.
if (new URL(location.href).searchParams.has("native")) import("./native.js");
else import("./app.js");
