// Records of the BODACC open-data API (dataset annonces-commerciales), captured on 2026-11-28 and
// trimmed to the keys that matter. On the wire `jugement`, `depot` and `listepersonnes` are JSON
// written as text inside the JSON record; JSON.stringify rebuilds that here. `complementJugement`
// is shortened: the real one names the court-appointed administrators.

export const ADMINISTRATOR_NAME = "Maître Camille Exemple";

export function bodaccReply(...results: object[]) {
  return { total_count: results.length, results };
}

function publicUrl(id: string): string {
  return `https://www.bodacc.fr/pages/annonces-commerciales-detail/?q.id=id:${id}`;
}

/** What every announcement of CAMAIEU INTERNATIONAL (SIREN 345086177) shares. */
function camaieu(id: string, dateparution: string, familleavis: string, blocks: object) {
  return {
    id,
    publicationavis: id.slice(0, 1),
    dateparution,
    typeavis: "annonce",
    typeavis_lib: "Avis initial",
    familleavis,
    tribunal: "TRIBUNAL DE COMMERCE DE LILLE MÉTROPOLE",
    commercant: "CAMAIEU INTERNATIONAL",
    ville: "Roubaix",
    registre: ["345 086 177", "345086177"],
    cp: "59100",
    listepersonnes: JSON.stringify({
      personne: { typePersonne: "pm", denomination: "CAMAIEU INTERNATIONAL" },
    }),
    jugement: null,
    radiationaurcs: null,
    depot: null,
    parutionavisprecedent: null,
    url_complete: publicUrl(id),
    ...blocks,
  };
}

function judgment(famille: string, nature: string, date: string): { jugement: string } {
  return {
    jugement: JSON.stringify({
      famille,
      nature,
      date,
      complementJugement: `${nature}, désignant administrateur ${ADMINISTRATOR_NAME}`,
      type: "initial",
    }),
  };
}

export const receivershipOpening = camaieu(
  "A20200107658",
  "2020-06-04",
  "collective",
  judgment(
    "Jugement d'ouverture",
    "Jugement d'ouverture d'une procédure de redressement judiciaire",
    "2020-05-26",
  ),
);

export const liquidation = camaieu(
  "A202100812603",
  "2021-04-25",
  "collective",
  judgment("Jugement prononçant", "Jugement de conversion en liquidation judiciaire", "2021-04-14"),
);

const salePlan = camaieu(
  "A20200165944",
  "2020-08-26",
  "collective",
  judgment("Extrait de jugement", "Jugement arrêtant un plan de cession", "2020-08-17"),
);

const conciliation = camaieu(
  "A201900632505",
  "2019-03-29",
  "conciliation",
  judgment("Extrait de jugement", "Jugement d'homologation de l'accord", "2019-03-20"),
);

const oldFiling = camaieu("C200900385191", "2009-06-17", "dpc", {
  depot: JSON.stringify({ dateCloture: "2007-12-31", typeDepot: "Comptes annuels et rapports" }),
});

/** Newest first, as `order_by=dateparution desc` returns them. */
export const camaieuReply = bodaccReply(
  liquidation,
  salePlan,
  receivershipOpening,
  conciliation,
  oldFiling,
);

function vinciFiling(id: string, dateparution: string, dateCloture: string, typeDepot: string) {
  return {
    id,
    publicationavis: "C",
    dateparution,
    typeavis: "annonce",
    familleavis: "dpc",
    commercant: "VINCI",
    registre: ["552 037 806", "552037806"],
    jugement: null,
    radiationaurcs: null,
    depot: JSON.stringify({ dateCloture, typeDepot }),
    parutionavisprecedent: null,
    url_complete: publicUrl(id),
  };
}

/** VINCI (SIREN 552037806): 38 announcements, all account filings. The three newest are here. */
export const vinciReply = bodaccReply(
  vinciFiling("C202600847353", "2026-05-02", "2025-12-31", "Comptes annuels et rapports"),
  vinciFiling("C202600847352", "2026-05-02", "2025-12-31", "Comptes consolidés et rapports"),
  vinciFiling("C202501016096", "2025-05-27", "2024-12-31", "Comptes consolidés et rapports"),
);

/** Captured for a SIREN with no announcement in the families we ask for. */
export const emptyReply = bodaccReply();

/** Captured reply to a `where` clause the server cannot parse (HTTP 400). */
export const odsqlError = {
  error_code: "ODSQLSyntaxError",
  message:
    "ODSQL syntax exception: unexpected = at position 9 in registre==. Clause(s) containing the error(s): where.",
};
