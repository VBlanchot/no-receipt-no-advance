import { describe, expect, it } from "vitest";

import { filesWithPrivateKeys, holdsPrivateKey } from "../../../scripts/refuse-secrets.mjs";

const KEY = "b7e151628aed2a6abf7158809cf4f3c762e7160f38b4da56a784d9045190cfef";

describe("holdsPrivateKey", () => {
  it("finds the key file that keygen prints", () => {
    const keyFile = JSON.stringify({
      network: "testnet-10",
      address: "kaspatest:q",
      privateKey: KEY,
    });
    expect(holdsPrivateKey(keyFile)).toBe(true);
  });

  it("finds a key pasted as an environment variable", () => {
    expect(holdsPrivateKey(`KASPA_PRIVATE_KEY=${KEY}`)).toBe(true);
    expect(holdsPrivateKey(`private_key: "${KEY}"`)).toBe(true);
  });

  it("lets through hashes and txids, which have the same shape under another name", () => {
    expect(holdsPrivateKey(`"receiptHash": "${KEY}"`)).toBe(false);
    expect(holdsPrivateKey(`Lock transaction ${KEY}`)).toBe(false);
  });

  it("lets through the name alone, as in docs and code", () => {
    expect(holdsPrivateKey("privateKey: keypair.privateKey,")).toBe(false);
  });
});

describe("filesWithPrivateKeys", () => {
  it("names only the files that hold a key", () => {
    const files: Record<string, string> = {
      "notes.md": "nothing secret",
      "financier.json": `{"privateKey":"${KEY}"}`,
    };
    expect(filesWithPrivateKeys(Object.keys(files), (path) => files[path] ?? "")).toEqual([
      "financier.json",
    ]);
  });
});
