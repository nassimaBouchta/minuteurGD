// Arabic UI text. Keys come from en.ts. The layout is right-to-left; numbers
// always use Western digits, so none appear in Arabic-Indic form here.
// Agreed terms: Proposition = الحكومة, Opposition = المعارضة, POI = مداخلة
// (plural مداخلات), Request POI = طلب مداخلة.
import type { Messages } from "./en.ts";

export const ar: Messages = {
  appTitle: "مؤقت المناظرة",

  languageName: { fr: "Français", en: "English", ar: "العربية" },

  side: { prop: "الحكومة", opp: "المعارضة" },

  position: { 1: "المتحدث الأول", 2: "المتحدث الثاني", 3: "المتحدث الثالث" },

  slot: {
    "prop-1st": "المتحدث الأول للحكومة",
    "opp-1st": "المتحدث الأول للمعارضة",
    "prop-2nd": "المتحدث الثاني للحكومة",
    "opp-2nd": "المتحدث الثاني للمعارضة",
    "prop-3rd": "المتحدث الثالث للحكومة",
    "opp-3rd": "المتحدث الثالث للمعارضة",
    "opp-reply": "خطاب الرد للمعارضة",
    "prop-reply": "خطاب الرد للحكومة",
  },

  band: {
    waiting: "في الانتظار",
    protected: "وقت محمي",
    open: "وقت مفتوح",
    safe: "فترة أمان",
    question: "وقت السؤال",
    noPois: "بدون مداخلات",
    paused: "متوقف مؤقتًا",
    finished: "انتهت المناظرة",
  },

  poiStatus: { pending: "قيد الانتظار", later: "لاحقًا" },

  rejection: {
    NOT_OPPONENT: "الفريق المنافس فقط يمكنه طلب مداخلة",
    PROTECTED_TIME: "وقت محمي",
    SAFE_TIME: "فترة أمان",
    QUESTION_ACTIVE: "سؤال جارٍ",
    POI_NOT_ALLOWED: "لا مداخلات في هذا الخطاب",
    NOT_SPEAKER: "المتحدث فقط يمكنه القيام بذلك",
    NO_SUCH_POPUP: "هذا الطلب لم يعد موجودًا",
    NOT_RUNNING: "لا يوجد خطاب جارٍ",
    PAUSED: "متوقف مؤقتًا",
    NAME_TAKEN: "هذا الاسم محجوز",
    NOT_ADMIN: "المشرف فقط يمكنه القيام بذلك",
    BAD_TOKEN: "لم يتم التعرف على هذا الجهاز. انضم مرة أخرى.",
    INVALID_COMMAND: "غير ممكن الآن",
    NOTHING_TO_UNDO: "لا يوجد ما يمكن التراجع عنه",
    POOL_EMPTY: "نفد رصيد وقت هذا الفريق: ارفعه في الإعدادات",
    ROUND_FINISHED: "انتهت المناظرة",
    AUTHORITY_OFFLINE: "جهاز المشرف غير متصل",
  },

  event: {
    ROUND_CREATED: "إنشاء المناظرة",
    CONFIG_UPDATED: "تعديل الإعدادات",
    NAME_CLAIMED: "اختيار الاسم",
    CLAIM_RELEASED: "تحرير الاسم",
    SPEECH_STARTED: "بدء الخطاب",
    SPEECH_ENDED: "نهاية الخطاب",
    PAUSED: "إيقاف مؤقت",
    RESUMED: "استئناف",
    POI_REQUESTED: "طلب مداخلة",
    POI_WITHDRAWN: "سحب المداخلة",
    POI_DECLINED: "رفض المداخلة",
    POI_LATER: "تأجيل المداخلة",
    POI_ACCEPTED: "قبول المداخلة",
    QUESTION_ENDED: "انتهاء وقت السؤال",
    POPUPS_CLEARED: "مسح الطلبات",
    UNDO: "تراجع",
    ROUND_CLOSED: "إغلاق المناظرة",
  },

  actor: { admin: "المشرف", auto: "تلقائي" },

  setup: {
    newRound: "مناظرة جديدة",
    settings: "إعدادات المناظرة",
    language: "اللغة",
    teams: "الفريقان",
    teamName: "اسم الفريق",
    replySpeaker: "متحدث خطاب الرد",
    timing: "التوقيت",
    timeMode: "نظام الوقت",
    timeModeName: { individual: "فردي", interactive: "تفاعلي" },
    timeModeHint: {
      individual: "لكل خطاب مدته الخاصة.",
      interactive: "يتقاسم كل فريق رصيدًا واحدًا من الوقت.",
    },
    poolOf: "رصيد وقت {team}",
    openingProtected: "الوقت المحمي في البداية",
    closingProtected: "الوقت المحمي في النهاية",
    question: "وقت السؤال",
    safe: "فترة الأمان",
    secondsUnit: "ث",
    speechLength: "مدة الخطاب",
    replyLength: "مدة خطاب الرد",
    poolFollows: "يتبع رصيد كل فريق المدتين (3 × مدة الخطاب + مدة خطاب الرد) ما لم تكتبه بنفسك.",
    poolsFixed: "أثناء المناظرة، لا يغيّر تعديل المدتين رصيد الفريقين. عدّل الرصيد هنا مباشرة.",
    create: "إنشاء المناظرة",
    save: "حفظ الإعدادات",
    cancel: "إلغاء",
    error: {
      required: "مطلوب",
      duration: "أدخل الوقت بصيغة دقائق:ثوانٍ، مثل 5:00",
      seconds: "أدخل عددًا صحيحًا من الثواني",
      positive: "يجب أن تكون أكبر من 0",
      poolAbove: "يجب أن تتجاوز {time}، وهو الوقت الذي استخدمه هذا الفريق",
    },
    locked: {
      timeMode: "مقفل منذ بدء الخطاب الأول",
      pool: "مقفل أثناء حديث هذا الفريق",
      speaker: "مقفل: بدأ هذا الخطاب",
    },
  },

  live: {
    next: "التالي",
    questionFrom: "سؤال من {name}",
    pool: "الرصيد",
    pois: "المداخلات",
    noRequests: "لا توجد طلبات",
    requestPoi: "طلب مداخلة",
    accept: "قبول",
    later: "لاحقًا",
    decline: "رفض",
    withdraw: "سحب",
    storageFailed: "تعذّر حفظ هذه المناظرة على هذا الجهاز. لا تُعِد تحميل الصفحة.",
  },

  controls: {
    start: "بدء الخطاب",
    end: "إنهاء الخطاب",
    confirmEnd: "إنهاء هذا الخطاب؟",
    pause: "إيقاف مؤقت",
    resume: "استئناف",
    undo: "تراجع",
    settings: "الإعدادات",
    log: "السجل",
    closeRound: "إغلاق المناظرة",
    confirmClose: "إغلاق المناظرة؟ سيُحذف سجلها من هذا الجهاز.",
    cancel: "إلغاء",
    closePanel: "إغلاق",
  },

  log: {
    title: "سجل الأحداث",
    undone: "أُلغي",
  },
};
