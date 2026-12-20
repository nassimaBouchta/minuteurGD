// French UI text. Keys come from en.ts. French punctuation takes a no-break
// space (\u00a0) before : ? and !.
import type { Messages } from "./en.ts";

export const fr: Messages = {
  appTitle: "Chronomètre de débat WSD",

  languageName: { fr: "Français", en: "English", ar: "العربية" },

  side: { prop: "Proposition", opp: "Opposition" },

  position: { 1: "1er orateur", 2: "2e orateur", 3: "3e orateur" },

  slot: {
    "prop-1st": "1er orateur de la Proposition",
    "opp-1st": "1er orateur de l'Opposition",
    "prop-2nd": "2e orateur de la Proposition",
    "opp-2nd": "2e orateur de l'Opposition",
    "prop-3rd": "3e orateur de la Proposition",
    "opp-3rd": "3e orateur de l'Opposition",
    "opp-reply": "Réplique de l'Opposition",
    "prop-reply": "Réplique de la Proposition",
  },

  band: {
    waiting: "En attente",
    protected: "Temps protégé",
    open: "Temps ouvert",
    safe: "Temps de répit",
    question: "Temps de question",
    noPois: "Sans points d'information",
    paused: "En pause",
    finished: "Terminé",
  },

  poiStatus: { pending: "En attente", later: "Plus tard" },

  rejection: {
    NOT_OPPONENT: "Seule l'équipe adverse peut demander un point d'information",
    PROTECTED_TIME: "Temps protégé",
    SAFE_TIME: "Temps de répit",
    QUESTION_ACTIVE: "Question en cours",
    POI_NOT_ALLOWED: "Pas de points d'information dans ce discours",
    NOT_SPEAKER: "Seul l'orateur peut faire cela",
    NO_SUCH_POPUP: "Cette demande n'existe plus",
    NOT_RUNNING: "Aucun discours en cours",
    PAUSED: "En pause",
    NAME_TAKEN: "Ce nom est déjà pris",
    NOT_ADMIN: "Seul l'administrateur peut faire cela",
    BAD_TOKEN: "Appareil non reconnu. Rejoignez le débat à nouveau.",
    INVALID_COMMAND: "Impossible pour le moment",
    NOTHING_TO_UNDO: "Rien à annuler",
    POOL_EMPTY: "La réserve de temps de cette équipe est épuisée\u00a0: augmentez-la dans les paramètres",
    ROUND_FINISHED: "Le débat est terminé",
    AUTHORITY_OFFLINE: "L'appareil de l'administrateur est hors ligne",
  },

  event: {
    ROUND_CREATED: "Débat créé",
    CONFIG_UPDATED: "Paramètres modifiés",
    NAME_CLAIMED: "Nom choisi",
    CLAIM_RELEASED: "Nom libéré",
    SPEECH_STARTED: "Discours commencé",
    SPEECH_ENDED: "Discours terminé",
    PAUSED: "Mis en pause",
    RESUMED: "Repris",
    POI_REQUESTED: "Point d'information demandé",
    POI_WITHDRAWN: "Point d'information retiré",
    POI_DECLINED: "Point d'information refusé",
    POI_LATER: "Point d'information reporté",
    POI_ACCEPTED: "Point d'information accepté",
    QUESTION_ENDED: "Fin du temps de question",
    POPUPS_CLEARED: "Demandes effacées",
    UNDO: "Annulation",
    ROUND_CLOSED: "Débat clôturé",
  },

  actor: { admin: "Administrateur", auto: "Automatique" },

  setup: {
    newRound: "Nouveau débat",
    settings: "Paramètres du débat",
    language: "Langue",
    teams: "Équipes",
    teamName: "Nom de l'équipe",
    replySpeaker: "Orateur de la réplique",
    timing: "Temps",
    timeMode: "Mode de temps",
    timeModeName: { individual: "Individuel", interactive: "Interactif" },
    timeModeHint: {
      individual: "Chaque discours a sa propre durée.",
      interactive: "Chaque équipe partage une réserve de temps.",
    },
    poolOf: "Réserve de temps\u00a0: {team}",
    openingProtected: "Temps protégé d'ouverture",
    closingProtected: "Temps protégé de clôture",
    question: "Temps de question",
    safe: "Temps de répit",
    secondsUnit: "s",
    speechLength: "Durée des discours",
    replyLength: "Durée des répliques",
    poolFollows: "La réserve de chaque équipe suit les durées (3 × durée des discours + durée des répliques) tant que vous ne la saisissez pas vous-même.",
    poolsFixed: "Pendant le débat, modifier une durée ne change pas les réserves. Modifiez-les ici.",
    create: "Créer le débat",
    save: "Enregistrer",
    cancel: "Fermer sans enregistrer",
    error: {
      required: "Obligatoire",
      duration: "Saisissez une durée au format m:ss, par exemple 5:00",
      seconds: "Saisissez un nombre entier de secondes",
      positive: "Doit être supérieur à 0",
      poolAbove: "Doit dépasser {time}, le temps déjà utilisé par cette équipe",
    },
    locked: {
      timeMode: "Verrouillé dès le début du premier discours",
      pool: "Verrouillé pendant que cette équipe parle",
      speaker: "Verrouillé\u00a0: ce discours a commencé",
    },
  },

  live: {
    next: "Ensuite",
    questionFrom: "Question de {name}",
    pool: "Réserve",
    pois: "Points d'information",
    noRequests: "Aucune demande",
    requestPoi: "Demander un point d'information",
    accept: "Accepter",
    later: "Plus tard",
    decline: "Refuser",
    withdraw: "Retirer",
    storageFailed: "Ce débat n'a pas pu être enregistré sur cet appareil. Ne rechargez pas la page.",
  },

  controls: {
    start: "Commencer le discours",
    end: "Terminer le discours",
    confirmEnd: "Terminer ce discours\u00a0?",
    pause: "Pause",
    resume: "Reprendre",
    undo: "Annuler",
    settings: "Paramètres",
    log: "Journal",
    closeRound: "Clôturer le débat",
    confirmClose: "Clôturer le débat\u00a0? Son journal sera supprimé de cet appareil.",
    cancel: "Retour",
    closePanel: "Fermer",
  },

  log: {
    title: "Journal des événements",
    undone: "Annulé",
  },
};
