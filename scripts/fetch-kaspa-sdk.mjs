// The npm package `kaspa-wasm` is obsolete, so the SDK comes from the official rusty-kaspa release.
// It is pinned by version AND by SHA-256: a re-uploaded or tampered archive is refused before a
// single file reaches `vendor/`, which is where the code that signs transactions is loaded from.
import { createHash } from "node:crypto";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { unzipSync } from "fflate";

const SDK_VERSION = "v2.0.1";
const ARCHIVE_URL = `https://github.com/kaspanet/rusty-kaspa/releases/download/${SDK_VERSION}/kaspa-wasm32-sdk-${SDK_VERSION}.zip`;
// Equal to the asset digest GitHub publishes for this release (compared on 2026-11-28).
const ARCHIVE_SHA256 = "7eaffac9cd920ef2fdf540c6e10f2a2b7761170ebc62ec57dfa0f71c64567a71";
// The archive also ships browser and debug builds; only the Node.js release build is vendored.
const NODE_BUILD_PREFIX = "kaspa-wasm32-sdk/nodejs/kaspa/";
const VENDOR_DIR = fileURLToPath(new URL("../vendor/kaspa-wasm/", import.meta.url));

/**
 * @param {Uint8Array} archive
 * @param {string} expectedSha256 lowercase hex
 */
export function assertChecksum(archive, expectedSha256) {
  const actualSha256 = createHash("sha256").update(archive).digest("hex");
  if (actualSha256 !== expectedSha256) {
    throw new Error(
      `Checksum mismatch: expected ${expectedSha256}, got ${actualSha256}. Archive refused.`,
    );
  }
}

/**
 * @param {Uint8Array} archive
 * @param {string} expectedSha256 lowercase hex
 * @param {string} targetDir
 */
export function installNodeBuild(archive, expectedSha256, targetDir) {
  assertChecksum(archive, expectedSha256);
  const files = unzipSync(archive, {
    filter: ({ name }) => name.startsWith(NODE_BUILD_PREFIX) && !name.endsWith("/"),
  });
  // A leftover file from another SDK version must never be mixed with the pinned one.
  rmSync(targetDir, { recursive: true, force: true });
  for (const [name, content] of Object.entries(files)) {
    const target = join(targetDir, name.slice(NODE_BUILD_PREFIX.length));
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, content);
  }
}

async function main() {
  const response = await fetch(ARCHIVE_URL);
  if (!response.ok) {
    throw new Error(`Download failed: HTTP ${response.status} for ${ARCHIVE_URL}`);
  }
  installNodeBuild(new Uint8Array(await response.arrayBuffer()), ARCHIVE_SHA256, VENDOR_DIR);
  process.stdout.write(`Kaspa WASM SDK ${SDK_VERSION} verified and extracted to ${VENDOR_DIR}\n`);
}

// Tests import this module for its functions: only a direct run may download.
if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  await main();
}
