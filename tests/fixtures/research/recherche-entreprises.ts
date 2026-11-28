// Replies of GET https://recherche-entreprises.api.gouv.fr/search?q={SIREN}&minimal=true
// &include=siege,complements, captured on 2026-11-28 and trimmed: `siege` and `complements` carry
// many more keys on the wire. The sole proprietorship is fictitious, because a real one would put
// a person's name in the repository.

/** The envelope of every reply; with no record it is the capture for the unknown q=000000000. */
export function registryReply(...results: object[]) {
  return { results, total_results: results.length, page: 1, per_page: 1, total_pages: 1 };
}

const legalEntityComplements = {
  est_entrepreneur_individuel: false,
  est_association: false,
  est_service_public: null,
};

export const leonGrosse = {
  siren: "745420653",
  siren_conserve: null,
  nom_complet: "LEON GROSSE",
  nom_raison_sociale: "LEON GROSSE",
  sigle: null,
  nombre_etablissements: 94,
  nombre_etablissements_ouverts: 22,
  activite_principale: "41.20B",
  activite_principale_naf25: "41.00H",
  categorie_entreprise: "ETI",
  date_creation: "1954-01-01",
  date_fermeture: null,
  etat_administratif: "A",
  nature_juridique: "5699",
  section_activite_principale: "F",
  tranche_effectif_salarie: "42",
  annee_tranche_effectif_salarie: "2024",
  statut_diffusion: "O",
  siege: {
    siret: "74542065300016",
    adresse: "RUE DE L'AVENIR 73100 AIX-LES-BAINS",
    code_postal: "73100",
    libelle_commune: "AIX-LES-BAINS",
    etat_administratif: "A",
    date_fermeture: null,
  },
  complements: legalEntityComplements,
};

/** A SARL closed on 2023-12-31: the register says "C" (ceased). */
export const ceasedCompany = {
  siren: "351681069",
  siren_conserve: null,
  nom_complet: "CAMAIEU",
  nom_raison_sociale: "CAMAIEU",
  sigle: null,
  activite_principale: "31.09B",
  activite_principale_naf25: null,
  categorie_entreprise: null,
  date_creation: "1989-08-01",
  date_fermeture: "2023-12-31",
  etat_administratif: "C",
  nature_juridique: "5499",
  section_activite_principale: "C",
  tranche_effectif_salarie: "NN",
  annee_tranche_effectif_salarie: null,
  statut_diffusion: "O",
  siege: {
    siret: "35168106900024",
    adresse: "19 RUE DE PROVINS 77131 TOUQUIN",
    code_postal: "77131",
    libelle_commune: "TOUQUIN",
    etat_administratif: "F",
    date_fermeture: "2023-12-15",
  },
  complements: legalEntityComplements,
};

export const PERSON_NAME = "CAMILLE EXEMPLE";

/** The shape the API gives for a natural person: no legal name, the person's name as display name. */
export const soleProprietorship = {
  siren: "300000007",
  siren_conserve: null,
  nom_complet: PERSON_NAME,
  nom_raison_sociale: null,
  sigle: null,
  activite_principale: "43.32A",
  categorie_entreprise: "PME",
  date_creation: "2011-03-01",
  date_fermeture: null,
  etat_administratif: "A",
  nature_juridique: "1000",
  section_activite_principale: "F",
  tranche_effectif_salarie: null,
  annee_tranche_effectif_salarie: null,
  statut_diffusion: "O",
  siege: {
    siret: "30000000700012",
    adresse: "1 RUE DE L'EXEMPLE 73000 CHAMBERY",
    code_postal: "73000",
    libelle_commune: "CHAMBERY",
    etat_administratif: "A",
    date_fermeture: null,
  },
  complements: { ...legalEntityComplements, est_entrepreneur_individuel: true },
};
