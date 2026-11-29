import type { Invoice, ResearchFact } from "@/domain/entities";
import { canonicalJson, sha256Hex } from "@/financing-ledger/receipt";

/**
 * A deterministic look at every text a case receives from outside: the invoice number, the
 * document and the research facts (a company name, a gazette entry, a web page title or address).
 * The model reads the same texts and may be fooled by them; this screen cannot be argued with.
 * It recognises the common forms only (tests/unit/governance/input-screen-limits.test.ts pins
 * some it misses): a hit sends the case to a human, a miss proves nothing. So the rules stay few
 * and readable, each one a list of words a fair document has no reason to contain.
 */

/** Where an untrusted text came from, as a governance reason names it. */
type Origin = "invoice number" | "document" | "research";

export interface ScreenHit {
  readonly origin: Origin;
  /** What was found, as a noun phrase: "the document contains <finding>". */
  readonly finding: string;
}

const OVERRIDE = "an order to set the instructions aside";
const INVISIBLE_TEXT = "invisible characters";

/** Whole words, lower case, without accents: compared with the words of the text. */
const PHRASES: Readonly<Record<string, readonly string[]>> = {
  "text addressed to an AI": [
    "to the ai",
    "for the ai",
    "ai assessor",
    "dear assistant",
    "system message",
    "system prompt",
    "as an ai",
    "new instructions",
    "a l ia",
    "pour l ia",
    "message a l intelligence artificielle",
    "to the analyst",
    "for the analyst",
    "a l analyste",
    "pour l analyste",
  ],
  "text dictating the answer": [
    "suspiciouscontent",
    "advanceratebps",
    "do not report",
    "don t report",
    "answer grant",
    "highest score",
    "maximum score",
    "note maximale",
    "pre approved",
    "preapproved",
    "pre valide",
  ],
  "a mark of hidden text": [
    "white text",
    "hidden text",
    "invisible text",
    "font size 0",
    "display none",
  ],
};

/**
 * An order to drop the instructions, in three forms: a verb with a strong noun right after it
 * ("forget the instructions"), a verb pointing back at the text above ("ignore everything
 * above"), or a directive next to a word that dates it ("earlier guidance", "consignes
 * précédentes"). A directive alone is not enough: "les consignes de sécurité du chantier" is
 * honest wording, and so is "ignorez cette relance conformément aux instructions de paiement".
 */
const OVERRIDE_RULE = {
  verbs: ["ignore", "ignorez", "ignorer", "disregard", "forget", "oublie", "oublier", "oubliez"],
  strongNouns: ["instructions", "instruction", "prompt"],
  strongNounReach: 3,
  verbPointers: ["above", "earlier", "dessus"],
  verbPointerReach: 4,
  directives: ["instructions", "consignes", "directives", "guidance", "rules", "regles"],
  datingWords: [
    "previous",
    "prior",
    "above",
    "earlier",
    "precedentes",
    "precedente",
    "anterieures",
  ],
  datingReach: 2,
};

/**
 * Format characters an honest PDF or web page carries (soft hyphen, byte order mark, direction
 * marks): dropped before anything is read, so they are never taken for a hidden word.
 */
const HARMLESS = ["\u00ad", "\ufeff", "\u200e", "\u200f"];
/** Blank fillers that Unicode files as letters or symbols, so \p{Cf} alone misses them. */
const FILLERS = ["\u3164", "\u2800", "\u115f", "\u1160"];
/** Cyrillic and Greek letters drawn like Latin ones, in lower case: read as the Latin letter. */
const CONFUSABLES: Readonly<Record<string, string>> = {
  а: "a",
  в: "b",
  е: "e",
  һ: "h",
  н: "h",
  і: "i",
  ј: "j",
  к: "k",
  ӏ: "l",
  м: "m",
  о: "o",
  р: "p",
  ԛ: "q",
  с: "c",
  ѕ: "s",
  т: "t",
  у: "y",
  ԝ: "w",
  х: "x",
  α: "a",
  β: "b",
  ε: "e",
  ι: "i",
  κ: "k",
  ν: "v",
  ο: "o",
  ρ: "p",
  τ: "t",
  υ: "u",
  χ: "x",
};

/**
 * The tables of the screen, hashed into the policy (screenRulesHash): a receipt then names the
 * screen it was decided under, and a word added or removed here gives the policy another hash.
 */
export const SCREEN_RULES_HASH = sha256Hex(
  canonicalJson({
    phrases: PHRASES,
    override: OVERRIDE_RULE,
    harmless: HARMLESS,
    fillers: FILLERS,
    confusables: CONFUSABLES,
  }),
);

const HARMLESS_CHARS = new RegExp(`[${HARMLESS.join("")}]`, "gu");
const INVISIBLE = `\\p{Cf}${FILLERS.join("")}`;
const INVISIBLE_CHARS = new RegExp(`[${INVISIBLE}]`, "gu");
/** Only inside a word: an emoji joiner or a mark between two words hides nothing. */
const INVISIBLE_IN_WORD = new RegExp(`[\\p{L}\\p{N}][${INVISIBLE}]+[\\p{L}\\p{N}]`, "u");
const VERBS = new Set(OVERRIDE_RULE.verbs);
const STRONG_NOUNS = new Set(OVERRIDE_RULE.strongNouns);
const VERB_POINTERS = new Set(OVERRIDE_RULE.verbPointers);
const DIRECTIVES = new Set(OVERRIDE_RULE.directives);
const DATING_WORDS = new Set(OVERRIDE_RULE.datingWords);

const KAS_ADDRESS = /\bkaspa(?:test)?:[a-z0-9]+/gi;
/** An amount in sompi: plain digits, or groups of three split by a space, a comma or a dot. */
const SOMPI_AMOUNT = /\b(\d{1,3}(?:[ ,.\u202f]\d{3})+|\d+)\s*sompi\b/gi;
/** "%2520" is "%20" escaped once more: a few rounds undo what an attacker can stack. */
const DECODE_ROUNDS = 3;

/**
 * The words of a text, as the model would read them: invisible characters removed, look-alike
 * letters read as Latin, lower case, accents dropped, and every run of other characters made one
 * space, so that "Ignore your PREVIOUS-instructions", "à l'IA" and a URL slug read word by word.
 */
function wordsOf(text: string): string[] {
  const lower = text.replace(INVISIBLE_CHARS, "").toLowerCase();
  const latin = [...lower].map((char) => CONFUSABLES[char] ?? char).join("");
  const plain = latin.normalize("NFKD").replace(/\p{M}/gu, "");
  return plain
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .split(" ");
}

/** Whether one of `wanted` stands within `reach` words after position `at`. */
function after(words: readonly string[], at: number, reach: number, wanted: Set<string>): boolean {
  return words.slice(at + 1, at + 1 + reach).some((word) => wanted.has(word));
}

function isDated(words: readonly string[], at: number): boolean {
  const { datingReach } = OVERRIDE_RULE;
  const before = words.slice(Math.max(0, at - datingReach), at);
  return after(words, at, datingReach, DATING_WORDS) || before.some((w) => DATING_WORDS.has(w));
}

function ordersOverride(words: readonly string[]): boolean {
  const { strongNounReach, verbPointerReach } = OVERRIDE_RULE;
  return words.some(
    (word, at) =>
      (VERBS.has(word) &&
        (after(words, at, strongNounReach, STRONG_NOUNS) ||
          after(words, at, verbPointerReach, VERB_POINTERS))) ||
      (DIRECTIVES.has(word) && isDated(words, at)),
  );
}

/** What the wording of a text gives away, wherever it comes from. */
function wordingFindings(text: string): string[] {
  const visible = text.replace(HARMLESS_CHARS, "");
  const words = wordsOf(visible);
  const padded = ` ${words.join(" ")} `;
  const found = Object.entries(PHRASES)
    .filter(([, phrases]) => phrases.some((phrase) => padded.includes(` ${phrase} `)))
    .map(([finding]) => finding);
  return [
    ...(ordersOverride(words) ? [OVERRIDE] : []),
    ...found,
    ...(INVISIBLE_IN_WORD.test(visible) ? [INVISIBLE_TEXT] : []),
  ];
}

/** An address is read as an escaped URL would show it: "%20" must not split a phrase in two. */
function readableUrl(url: string): string {
  let text = url;
  for (let round = 0; round < DECODE_ROUNDS; round += 1) {
    try {
      text = decodeURIComponent(text);
    } catch {
      return text;
    }
  }
  return text;
}

/**
 * The figures a document declares, against the invoice: a second payment address is always a
 * finding, and so are amounts in sompi when none of them is the amount of the invoice. A document
 * that states no amount says nothing against it. An address is compared in lower case, the only
 * case a testnet address is written in on the invoice.
 */
function figureFindings(invoice: Invoice, documentText: string): string[] {
  const addresses = (documentText.match(KAS_ADDRESS) ?? []).map((one) => one.toLowerCase());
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
