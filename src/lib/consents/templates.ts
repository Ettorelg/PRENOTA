import type { ConsentKind } from "@/lib/categories/catalogue";

export const CONSENT_KINDS = ["TATTOO", "PIERCING"] as const satisfies readonly ConsentKind[];
export const CONSENT_KIND_LABELS: Record<ConsentKind, string> = { TATTOO: "Tatuaggio", PIERCING: "Piercing" };

export type ConsentTemplateInput = { title: string; body: string; questions: string[]; privacyNotice: string };

const HEALTH_QUESTIONS = [
  "Soffre di malattie cardiache, diabete, epilessia o disturbi della coagulazione?",
  "Assume farmaci anticoagulanti, cortisonici o immunosoppressori?",
  "Ha allergie note (lattice, nichel, metalli, pigmenti, disinfettanti, anestetici)?",
  "È in gravidanza o in allattamento?",
  "Ha malattie infettive in corso (es. epatite, HIV) o lesioni cutanee nella zona da trattare?",
  "Ha assunto alcol o sostanze stupefacenti nelle ultime 24 ore?",
];

const PRIVACY = "Informativa privacy (art. 13 Reg. UE 2016/679): i dati personali e le informazioni sulla salute riportate in questo modulo sono trattati dal titolare dell'attività esclusivamente per valutare l'idoneità al trattamento, tutelare la salute del cliente e adempiere agli obblighi di legge. Il conferimento è necessario per eseguire il trattamento. I dati sono conservati per il tempo previsto dalla normativa e non sono comunicati a terzi salvo obblighi di legge. Il cliente può esercitare i diritti di accesso, rettifica, limitazione e opposizione rivolgendosi al titolare e proporre reclamo al Garante per la protezione dei dati personali. La firma è registrata con data e ora e non può essere modificata.";

/** Modelli predefiniti (italiano). Da far verificare al titolare: non sostituiscono la consulenza legale. */
export const DEFAULT_CONSENT_TEMPLATES: Record<ConsentKind, ConsentTemplateInput> = {
  TATTOO: {
    title: "Consenso informato al tatuaggio",
    body: [
      "Dichiaro di essere maggiorenne oppure, se minorenne, di essere accompagnato da un genitore o tutore che firma il presente modulo. I tatuaggi su minori di 14 anni non vengono eseguiti.",
      "Sono stato informato che il tatuaggio è una pratica che comporta la perforazione della pelle e l'introduzione di pigmenti, con possibili rischi di infezione, reazioni allergiche, cicatrici e alterazioni del colore nel tempo, e che la rimozione è difficile e non sempre completa.",
      "Ho visionato e approvato disegno, dimensione, colori e posizione del lavoro.",
      "Dichiaro di aver risposto in modo veritiero alle domande sullo stato di salute e di aver ricevuto le istruzioni scritte per la cura del tatuaggio, che mi impegno a seguire.",
      "Sono consapevole che l'attività utilizza materiale monouso e sterile e pigmenti conformi alla normativa vigente.",
    ].join("\n\n"),
    questions: HEALTH_QUESTIONS,
    privacyNotice: PRIVACY,
  },
  PIERCING: {
    title: "Consenso informato al piercing",
    body: [
      "Dichiaro di essere maggiorenne oppure, se minorenne, di essere accompagnato da un genitore o tutore che firma il presente modulo.",
      "Sono stato informato che il piercing comporta la perforazione della pelle o della cartilagine e l'inserimento di un gioiello, con possibili rischi di infezione, reazioni allergiche ai metalli, cicatrici, migrazione o rigetto del gioiello.",
      "Ho scelto posizione e gioiello. Sono consapevole che i tempi di guarigione variano da alcune settimane a diversi mesi.",
      "Dichiaro di aver risposto in modo veritiero alle domande sullo stato di salute e di aver ricevuto le istruzioni scritte per la cura del piercing, che mi impegno a seguire.",
    ].join("\n\n"),
    questions: HEALTH_QUESTIONS,
    privacyNotice: PRIVACY,
  },
};
