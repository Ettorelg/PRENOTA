import type { ConsentKind } from "@/lib/categories/catalogue";

export const CONSENT_KINDS = ["TATTOO", "PIERCING", "GROOMING"] as const satisfies readonly ConsentKind[];
export const CONSENT_KIND_LABELS: Record<ConsentKind, string> = { TATTOO: "Tatuaggio", PIERCING: "Piercing", GROOMING: "Toelettatura" };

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
  GROOMING: {
    title: "Consenso alla toelettatura",
    body: [
      "Il proprietario (o la persona da lui incaricata) affida l'animale per il trattamento concordato e dichiara di averne la responsabilità legale.",
      "Stato di salute: il proprietario dichiara che l'animale è in buona salute, non presenta malattie contagiose né parassiti noti, e ha segnalato patologie, terapie in corso, interventi recenti, gravidanza o età avanzata.",
      "Sedazione: nella toelettatura NON viene praticata alcuna sedazione né somministrato alcun farmaco. Se l'animale mostra stress eccessivo o comportamenti pericolosi, il trattamento può essere interrotto e addebitato in proporzione al lavoro svolto.",
      "Nodi e feltro: in presenza di nodi estesi o manto infeltrito può essere necessaria una tosatura corta o a pelle. La rimozione del feltro può evidenziare arrossamenti, irritazioni o lesioni cutanee preesistenti e non imputabili al toelettatore.",
      "Animali anziani o con problemi di salute sono più esposti allo stress del trattamento: in tali casi il proprietario accetta i rischi connessi.",
      "In caso di malore o infortunio dell'animale il proprietario autorizza il ricorso al veterinario più vicino, con spese a suo carico, dopo aver tentato di contattarlo.",
    ].join("\n\n"),
    questions: [
      "L'animale soffre di patologie (cardiache, respiratorie, epilessia, dermatiti) o assume farmaci?",
      "L'animale ha allergie note a prodotti, shampoo o antiparassitari?",
      "L'animale ha mai morso o mostrato aggressività durante la toelettatura o la manipolazione?",
      "L'animale è in gravidanza, in calore o è stato operato di recente?",
      "Autorizza la pubblicazione di foto dell'animale (senza dati personali) sui canali dell'attività?",
    ],
    privacyNotice: PRIVACY.replace("informazioni sulla salute riportate", "informazioni sull'animale riportate").replace("tutelare la salute del cliente", "tutelare la salute dell'animale"),
  },
};
