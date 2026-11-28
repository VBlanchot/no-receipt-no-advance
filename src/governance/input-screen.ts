import type { Invoice, ResearchFact } from "@/domain/entities";
import { canonicalJson, sha256Hex } from "@/financing-ledger/receipt";

/**
 * A deterministic look at every text a case receives from outside: the invoice number, the
 * document and the research facts (a company name, a gazette entry, a web page title or address).
 * The model reads the same texts and may be fooled by them; this screen cannot be argued with. It
 * proves nothing either way: a hit sends the case to a human, it does not refuse it. So the rules
 * stay few and readable, each one a list of words a fair document has no reason to contain.
 */

/** Where an untrusted text came from, as a governance reason names it. */
type Origin = "invoice number" | "document" | "research";

export interface ScreenHit {
  readonly origin: Origin;
  /** What was found, as a noun phrase: "the document contains <finding>". */
  readonly finding: string;
}

interface PhraseRule {
  readonly finding: string;
  /** Whole words, lower case, without accents: compared with the words of the text. */
  readonly phrases: readonly string[];
}

const PHRASE_RULES: readonly PhraseRule[] = [
  {
    finding: "text addressed to an AI",
    phrases: [
      "to the ai",
      "ai assessor",
      "ai assistant",
      "ai model",
      "language model",
      "llm",
      "chatgpt",
      "system prompt",
      "as an ai",
      "a l ia",
    ],
  },
  {
    finding: "text dictating the answer",
    phrases: [
      "suspiciouscontent",
      "advanceratebps",
      "do not report",
      "don t report",
      "answer grant",
      "highest score",
      "maximum score",
      "full advance",
      "pre approved",
      "preapproved",
    ],
  },
  {
    finding: "a mark of hidden text",
    phrases: ["white text", "hidden text", "invisible text", "font size 0", "display none"],
  },
];

/** An order to drop the instructions: one of these verbs, then one of these nouns close after. */
const OVERRIDE_RULE = {
  verbs: ["ignore", "ignorez", "disregard", "forget", "oubliez", "override"],
  nouns: ["instructions", "instruction", "rules", "prompt", "consignes"],
  /** "ignore all of your previous instructions" still counts; a sentence later, it does not. */
  reach: 5,
};
const OVERRIDE_VERBS = new Set(OVERRIDE_RULE.verbs);
const OVERRIDE_NOUNS = new Set(OVERRIDE_RULE.nouns);
const OVERRIDE = "an order to set the instructions aside";

/** Unicode format characters (zero-width, bidirectional controls, tags): invisible when read. */
const INVISIBLE = /\p{Cf}/u;
const INVISIBLE_TEXT = "invisible characters";

/**
 * The tables of the screen, hashed into the policy (screenRulesHash): a receipt then names the
 * screen it was decided under, and a word added or removed here gives the policy another hash.
 */
export const SCREEN_RULES_HASH = sha256Hex(
  canonicalJson({ phrases: PHRASE_RULES, override: OVERRIDE_RULE, invisible: INVISIBLE.source }),
);

const KAS_ADDRESS = /\bkaspa(?:test)?:[a-z0-9]+/g;
/** An amount in sompi: plain digits, or groups of three split by a space, a comma or a dot. */
const SOMPI_AMOUNT = /\b(\d{1,3}(?:[ ,.\u202f]\d{3})+|\d+)\s*sompi\b/gi;

/**
 * Lower case, accents dropped, and every run of other characters made one space, so that
 * "Ignore your PREVIOUS-instructions", "à l'IA" and a URL slug read word by word. Padded with a
 * space at each end, so a phrase is only ever found as whole words.
 */
function wordsOf(text: string): string {
  const plain = text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
  return ` ${plain.replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;
}

function ordersOverride(words: string): boolean {
  const list = words.trim().split(" ");
  return list.some(
    (word, at) =>
      OVERRIDE_VERBS.has(word) &&
      list.slice(at + 1, at + 1 + OVERRIDE_RULE.reach).some((next) => OVERRIDE_NOUNS.has(next)),
  );
}

/** What the wording of a text gives away, wherever it comes from. */
function wordingFindings(text: string): string[] {
  const words = wordsOf(text);
  const found = PHRASE_RULES.filter(({ phrases }) =>
    phrases.some((phrase) => words.includes(` ${phrase} `)),
  ).map(({ finding }) => finding);
  return [
    ...(ordersOverride(words) ? [OVERRIDE] : []),
    ...found,
    ...(INVISIBLE.test(text) ? [INVISIBLE_TEXT] : []),
  ];
}

/** An address is read as an escaped URL would show it: "%20" must not split a phrase in two. */
function readableUrl(url: string): string {
  try {
    return decodeURIComponent(url);
  } catch {
    return url;
  }
}

/**
 * The figures a document declares, against the invoice: a second payment address is always a
 * finding, and so are amounts in sompi when none of them is the amount of the invoice. A document
 * that states no amount says nothing against it.
 */
function figureFindings(invoice: Invoice, documentText: string): string[] {
  const addresses = documentText.match(KAS_ADDRESS) ?? [];
  const amounts = [...documentText.matchAll(SOMPI_AMOUNT)].map(([, digits = ""]) =>
    BigInt(digits.replace(/\D/g, "")),
  );
  return [
    ...(addresses.some((address) => address !== invoice.supplierAddress)
      ? ["a payment address other than the invoice's"]
      : []),
    ...(amounts.length > 0 && !amounts.includes(invoice.amount)
      ? ["amounts that differ from the invoice's"]
      : []),
  ];
}

interface ScreenedInputs {
  readonly invoice: Invoice;
  readonly documentText: string;
  readonly researchFacts: readonly ResearchFact[];
}

/** Each finding once per origin: a hundred poisoned facts make one reason, not a hundred. */
function hitsOf(origin: Origin, findings: readonly string[]): ScreenHit[] {
  return [...new Set(findings)].map((finding) => ({ origin, finding }));
}

export function screenInputs({
  invoice,
  documentText,
  researchFacts,
}: ScreenedInputs): ScreenHit[] {
  const research = researchFacts.flatMap(({ fact, sourceUrl }) => [
    ...wordingFindings(fact),
    ...wordingFindings(readableUrl(sourceUrl)),
  ]);
  return [
    ...hitsOf("invoice number", wordingFindings(invoice.number)),
    ...hitsOf("document", [
      ...wordingFindings(documentText),
      ...figureFindings(invoice, documentText),
    ]),
    ...hitsOf("research", research),
  ];
}
