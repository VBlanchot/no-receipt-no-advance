// The command line of the receipt-bound flow. It takes no supplier: the advance goes where the
// receipt says, and the receipt is built from a demo case whose supplier governance whitelists.
import { parseArgs } from "node:util";

const USAGE = "Usage: node scripts/run-tn10-flow.mjs [--submit --financier-key <file>]";

/**
 * Submitting is never the default. Without `--submit` nothing leaves the machine, so a real key
 * has no business there: the dry run refuses it instead of ignoring it.
 *
 * @param {string[]} argv
 * @returns {{ submit: false } | { submit: true, financierKeyFile: string }}
 */
export function parseFlowOptions(argv) {
  const { values } = parseArgs({
    args: argv,
    strict: true,
    allowPositionals: false,
    options: {
      submit: { type: "boolean", default: false },
      "financier-key": { type: "string" },
    },
  });
  const financierKeyFile = values["financier-key"];
  if (values.submit && financierKeyFile !== undefined) {
    return { submit: true, financierKeyFile };
  }
  if (values.submit) {
    throw new Error(`--submit needs the financier's key file. ${USAGE}`);
  }
  if (financierKeyFile !== undefined) {
    throw new Error(`A dry run draws its own throwaway key and takes no argument. ${USAGE}`);
  }
  return { submit: false };
}
