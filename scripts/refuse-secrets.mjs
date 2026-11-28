// Run by lint-staged on every staged file: refuses the commit when one of them holds a Kaspa
// private key. `npm run keygen` prints one as JSON, and the key file is meant to live outside the
// repository; a copy pasted into a fixture, a doc or `.env.example` would be published for good.
//
// Only a 64-hex-digit value under a private-key name is refused: hashes and txids, which this
// repository is full of, have the same shape but never that name.
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const PRIVATE_KEY_ENTRY = /private[_-]?key["']?\s*[:=]\s*["']?[0-9a-f]{64}\b/i;

/**
 * @param {string} text
 * @returns {boolean}
 */
export function holdsPrivateKey(text) {
  return PRIVATE_KEY_ENTRY.test(text);
}

/**
 * @param {readonly string[]} paths
 * @param {(path: string) => string} read
 * @returns {string[]} the paths that hold a private key
 */
export function filesWithPrivateKeys(paths, read) {
  return paths.filter((path) => holdsPrivateKey(read(path)));
}

function main() {
  const offending = filesWithPrivateKeys(process.argv.slice(2), (path) =>
    readFileSync(path, "utf8"),
  );
  if (offending.length > 0) {
    process.stderr.write(
      `Commit refused: a private key is staged in ${offending.join(", ")}.\n` +
        "Keep key files outside the repository (see KASPA_FINANCIER_KEY_FILE in .env.example).\n",
    );
    process.exitCode = 1;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main();
}
