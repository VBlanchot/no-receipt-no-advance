import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { strToU8, zipSync } from "fflate";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { assertChecksum, installNodeBuild } from "../../../scripts/fetch-kaspa-sdk.mjs";

const archive = zipSync({
  "kaspa-wasm32-sdk/README.md": strToU8("top-level readme"),
  "kaspa-wasm32-sdk/web/kaspa/kaspa.js": strToU8("browser build"),
  "kaspa-wasm32-sdk/nodejs/kaspa-dev/kaspa.js": strToU8("debug build"),
  "kaspa-wasm32-sdk/nodejs/kaspa/kaspa.js": strToU8("node build"),
  "kaspa-wasm32-sdk/nodejs/kaspa/kaspa.d.ts": strToU8("typings"),
});
const archiveSha256 = createHash("sha256").update(archive).digest("hex");
const wrongSha256 = "0".repeat(64);

describe("assertChecksum", () => {
  it("accepts an archive whose SHA-256 matches the pinned one", () => {
    expect(() => assertChecksum(archive, archiveSha256)).not.toThrow();
  });

  it("refuses an archive whose SHA-256 differs from the pinned one", () => {
    expect(() => assertChecksum(archive, wrongSha256)).toThrow(/Checksum mismatch/);
  });

  it("refuses an archive altered by a single byte", () => {
    const tampered = Uint8Array.from(archive);
    tampered[tampered.length - 1] = (tampered.at(-1) ?? 0) ^ 1;

    expect(() => assertChecksum(tampered, archiveSha256)).toThrow(/Checksum mismatch/);
  });
});

describe("installNodeBuild", () => {
  let workDir: string;
  let targetDir: string;

  beforeEach(() => {
    workDir = mkdtempSync(join(tmpdir(), "nrna-sdk-"));
    targetDir = join(workDir, "kaspa-wasm");
  });

  afterEach(() => {
    rmSync(workDir, { recursive: true, force: true });
  });

  it("extracts nothing when the checksum is wrong", () => {
    expect(() => installNodeBuild(archive, wrongSha256, targetDir)).toThrow(/Checksum mismatch/);
    expect(existsSync(targetDir)).toBe(false);
  });

  it("extracts only the Node.js release build, typings included", () => {
    installNodeBuild(archive, archiveSha256, targetDir);

    expect(readdirSync(targetDir).sort()).toEqual(["kaspa.d.ts", "kaspa.js"]);
    expect(readFileSync(join(targetDir, "kaspa.js"), "utf8")).toBe("node build");
  });

  it("replaces a previous install instead of mixing two SDK versions", () => {
    const previous = zipSync({ "kaspa-wasm32-sdk/nodejs/kaspa/stale.js": strToU8("old") });
    const previousSha256 = createHash("sha256").update(previous).digest("hex");
    installNodeBuild(previous, previousSha256, targetDir);

    installNodeBuild(archive, archiveSha256, targetDir);

    expect(existsSync(join(targetDir, "stale.js"))).toBe(false);
  });
});
