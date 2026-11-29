// The command line of the covenant proof. For a real run the financier's key comes from a file,
// read by src/financing-ledger/kaspa/financier-key.ts, the loader the application uses too.
import { parseArgs } from "node:util";

const USAGE =
  "Usage: node scripts/prove-{covenant,repayment}.mjs [--submit --financier-key <file> --supplier <address>]";

/**
 * Without `--submit` nothing leaves the machine, so a real key has no business there: the dry
 * run refuses it instead of ignoring it.
 *
 * @param {string[]} argv
 * @returns {{ submit: false } | { submit: true, financierKeyFile: string, supplierAddress: string }}
 */
export function parseProofOptions(argv) {
  const { values } = parseArgs({
    args: argv,
    strict: true,
    allowPositionals: false,
    options: {
      submit: { type: "boolean", default: false },
      "financier-key": { type: "string" },
      supplier: { type: "string" },
    },
  });
  const given = [values["financier-key"], values.supplier];
  if (!values.submit) {
    if (given.some((value) => value !== undefined)) {
      throw new Error(`A dry run draws its own throwaway keys and takes no argument. ${USAGE}`);
    }
    return { submit: false };
  }
  const [financierKeyFile, supplierAddress] = given;
  if (financierKeyFile === undefined || supplierAddress === undefined) {
    throw new Error(`--submit needs the financier's key file and the supplier's address. ${USAGE}`);
  }
  return { submit: true, financierKeyFile, supplierAddress };
}
