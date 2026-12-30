/* ------------------------------------------------------------------ */
/*  Clinic Chatbot — Rule-based response engine                         */
/*  Phase 15A: All conversation is client-only.                         */
/*  No messages are stored in any database or sent to external services.*/
/* ------------------------------------------------------------------ */

import { CLINIC_INFO } from "@/lib/clinicInfo";

export type ChatRole = "user" | "assistant";

export interface QuickAction {
  label: string;
  payload: string;
  href?: string;
}

export interface ChatMessage {
  id: string;
  role: ChatRole;
  text: string;
  actions?: QuickAction[];
  timestamp: number;
}

export interface BotResponse {
  text: string;
  actions?: QuickAction[];
}

/* ---- Predefined quick actions ---- */
const a = (label: string, payload: string, href?: string): QuickAction => ({
  label,
  payload,
  href,
});

export const ACTIONS = {
  book:         a("Book an Appointment",  "book appointment",  "/booking"),
  specialists:  a("View Specialists",     "specialists",       "/specialists"),
  location:     a("Clinic Location",      "location"),
  hours:        a("Opening Hours",        "hours"),
  consultation: a("Consultation Info",    "consultation"),
  shop:         a("Medicine Shop",        "shop",              "/shop"),
  contact:      a("Contact the Clinic",   "contact"),
  owner:        a("Talk to the Owner",    "owner"),
  callUs:       a(`Call ${CLINIC_INFO.phone}`, "call",           CLINIC_INFO.phoneHref),
  emailUs:      a("Email the Clinic",        "email",           CLINIC_INFO.emailHref),
  ambulance:    a("Call Ambulance \u2014 102", "ambulance",       "tel:102"),
  police:       a("Call Police \u2014 100",     "police",          "tel:100"),
  whatsapp:     a("Chat with Clinic on WhatsApp", "whatsapp",    CLINIC_INFO.whatsappHref),
  prakriti:     a("Take Prakriti Pariksha",      "prakriti pariksha", "https://prakriti.drbishnuacharya.com"),
  simulator:    a("Play Clinic Simulator",        "clinic simulator",  "https://clinic.drbishnuacharya.com"),
} as const;

const MENU_ACTIONS: QuickAction[] = [
  ACTIONS.book,
  ACTIONS.specialists,
  ACTIONS.location,
  ACTIONS.hours,
  ACTIONS.consultation,
  ACTIONS.shop,
  ACTIONS.contact,
  ACTIONS.owner,
];

const UNKNOWN_ACTIONS: QuickAction[] = [
  ACTIONS.whatsapp,
  ACTIONS.book,
  ACTIONS.callUs,
  ACTIONS.emailUs,
];

const EMERGENCY_ACTIONS: QuickAction[] = [
  ACTIONS.ambulance,
  ACTIONS.police,
  ACTIONS.callUs,
];

const CONTACT_ACTIONS: QuickAction[] = [
  ACTIONS.callUs,
  ACTIONS.emailUs,
  ACTIONS.book,
];

/* ---- Intent detection ---- */
type Intent =
  | "emergency"
  | "medical"
  | "booking"
  | "specialists"
  | "location"
  | "hours"
  | "consultation"
  | "shop"
  | "medicineclarify"
  | "contact"
  | "human"
  | "owner"
  | "ayurveda"
  | "prakriti"
  | "simulator"
  | "capabilities"
  | "thanks"
  | "goodbye"
  | "greeting"
  | "acknowledgement"
  | "clarification"
  | "unknown";

/*
 * Word-boundary match for single-word keywords; plain substring for phrases.
 * Prevents short words like "hi" from matching inside longer words (e.g. "something").
 */
function wordMatch(text: string, kw: string): boolean {
  if (kw.includes(" ")) return text.includes(kw);
  try {
    return new RegExp(`\\b${kw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(text);
  } catch {
    return text.includes(kw);
  }
}

const INTENT_PATTERNS: Array<{ intent: Intent; keywords: string[] }> = [
  /* 1 — highest priority */
  {
    intent: "emergency",
    keywords: [
      "emergency", "severe chest pain", "chest pain", "cannot breathe",
      "can't breathe", "cant breathe", "unconscious", "heavy bleeding",
      "bleeding heavily", "suicide", "overdose", "dying", "heart attack",
      "stroke", "not breathing", "serious injury", "life threatening",
      "kill myself", "kill himself", "kill herself",
    ],
  },
  /* 2 */
  {
    intent: "medical",
    keywords: [
      "diagnose", "diagnosis", "what disease", "what illness", "medication",
      "dosage", "dose", "prescription", "medicine for", "treatment for",
      "cure for", "symptoms of", "do i have", "am i sick", "what is wrong",
      "what's wrong", "what treatment", "what medicine", "what should i take",
      "medicine to take", "should i take", "ayurveda cure",
      "rash", "stomach pain", "headache", "pain relief",
      "treat my", "treat me",
    ],
  },
  /* 3 */
  {
    intent: "booking",
    keywords: [
      "book", "appointment", "see doctor", "see a doctor", "checkup",
      "check up", "reserve", "book a slot", "schedule",
      "book appointment", "consult",
    ],
  },
  /* 4 */
  {
    intent: "specialists",
    keywords: [
      "specialist", "specialists", "visiting doctor", "available doctor",
      "sexologist", "dermatologist", "gynaecologist", "gynecologist",
      "cardiologist", "orthopaedic", "physiotherapy", "dentist",
      "ophthalmologist", "neurologist", "urologist", "psychiatrist",
      "what doctors", "which doctors",
    ],
  },
  /* 5 */
  {
    intent: "location",
    keywords: [
      "location", "address", "where", "directions", "find you",
      "clinic address", "where are you", "how to reach", "map",
      "baneshwor", "get there",
    ],
  },
  /* 6 */
  {
    intent: "hours",
    keywords: [
      "hours", "opening hours", "open", "timing", "timings",
      "when are you open", "working hours", "clinic open", "close time",
      "what time", "clinic hours",
    ],
  },
  /* 7 */
  {
    intent: "consultation",
    keywords: [
      "fee", "fees", "charge", "charges", "price", "cost", "how much",
      "rate", "rates", "consult fee", "consultation fee", "visit fee",
    ],
  },
  /* 8 */
  {
    intent: "shop",
    keywords: [
      "shop", "buy medicine", "purchase", "pharmacy",
      "products", "order medicine", "online shop", "medicine shop",
    ],
  },
  /* 8.5 — standalone "medicine" / "medicines" without a qualifying phrase */
  {
    intent: "medicineclarify",
    keywords: ["medicine", "medicines"],
  },
  /* 9 */
  {
    intent: "contact",
    keywords: [
      "contact", "phone", "call", "email", "reach the clinic",
      "get in touch", "clinic phone", "phone number", "email address",
      "call the clinic", "email the clinic",
    ],
  },
  /* 10 — explicit human / WhatsApp handoff */
  {
    intent: "human",
    keywords: [
      "speak to someone", "speak with someone", "speak to a person",
      "speak with the doctor", "speak to the doctor",
      "talk to someone", "talk to a person", "talk to the clinic",
      "connect me", "a human", "real person",
      "whatsapp", "can i speak", "live agent",
      "talk to a human", "reach a person",
    ],
  },
  /* 11 */
  {
    intent: "owner",
    keywords: [
      "owner", "dr bishnu", "dr. bishnu", "doctor bishnu", "acharya",
      "management", "clinic team", "team", "staff", "talk to owner",
    ],
  },
  /* 12 */
  {
    intent: "ayurveda",
    keywords: [
      "ayurveda", "aayurveda", "ayurved", "ayurvedic",
      "tell me about ayurveda", "what is ayurveda", "information about ayurveda",
      "learn more about ayurveda", "ayurvedic care", "more about ayurveda",
    ],
  },
  /* 12a */
  {
    intent: "prakriti",
    keywords: [
      "prakriti", "pariksha", "dosha", "vata", "pitta", "kapha",
      "body constitution", "constitution test", "ayurvedic assessment",
    ],
  },
  /* 12b */
  {
    intent: "simulator",
    keywords: [
      "game", "simulation", "simulator", "clinic game", "play",
      "interactive clinic", "medical game",
    ],
  },
  /* 13 */
  {
    intent: "capabilities",
    keywords: [
      "what can you do", "how can you help", "what can i ask",
      "what do you help with", "show me your options",
      "what can neo do", "what are you able to do",
    ],
  },
  /* 14 */
  {
    intent: "thanks",
    keywords: [
      "thank you", "thanks", "thank you very much", "appreciate it",
      "many thanks", "much appreciated",
    ],
  },
  /* 15 */
  {
    intent: "goodbye",
    keywords: [
      "bye", "goodbye", "see you", "talk later", "take care",
      "farewell", "see you soon",
    ],
  },
  /* 16 — greeting before acknowledgement: phrase keywords like "good morning" must
   *         be caught here before \bgood\b fires in acknowledgement below */
  {
    intent: "greeting",
    keywords: [
      "hello", "hi", "hey", "namaste", "good morning", "good afternoon",
      "good evening", "namaskar", "greetings", "howdy", "how are you",
    ],
  },
  /* 17 */
  {
    intent: "acknowledgement",
    keywords: [
      "good good", "sounds good", "all good", "very good",
      "got it", "understood",
      "good", "okay", "ok", "great", "nice", "alright",
    ],
  },
  /* 18 */
  {
    intent: "clarification",
    keywords: [
      "i don't understand", "i dont understand", "can you explain",
      "what", "huh", "sorry", "help",
    ],
  },
  /* 19 — unknown falls through automatically */
];

function detectIntent(input: string): Intent {
  const lower = input.toLowerCase().trim();
  for (const { intent, keywords } of INTENT_PATTERNS) {
    if (keywords.some((kw) => wordMatch(lower, kw))) return intent;
  }
  return "unknown";
}

/* ---- Optional settings for dynamic clinic info in responses ---- */

export interface ChatbotSettings {
  clinic_name?: string;
  doctor_name?: string;
  address?: string;
  hours_days?: string;
  hours_time?: string;
  phone?: string;
  phoneHref?: string;
  emailHref?: string;
  whatsappHref?: string;
}

/* ---- Public response functions ---- */

export function getWelcomeMessage(): BotResponse {
  return {
    text: `Namaste! I\u2019m Neo, the clinic assistant. I can help you book an appointment, find a specialist, check clinic information, or contact the clinic team.`,
    actions: MENU_ACTIONS,
  };
}

export function getBotResponse(input: string, s?: ChatbotSettings): BotResponse {
  const intent = detectIntent(input);

  // Dynamic values — fall back to CLINIC_INFO when settings aren't loaded yet
  const doctor    = s?.doctor_name ?? CLINIC_INFO.doctor;
  const name      = s?.clinic_name ?? CLINIC_INFO.name;
  const addr      = s?.address     ?? CLINIC_INFO.address;
  const hoursDays = s?.hours_days  ?? CLINIC_INFO.hoursDays;
  const hoursTime = s?.hours_time  ?? CLINIC_INFO.hoursTime;

  // Dynamic actions (use settings hrefs when available)
  const dynCallUs  = s?.phoneHref
    ? a(`Call ${s.phone ?? CLINIC_INFO.phone}`, "call", s.phoneHref)
    : ACTIONS.callUs;
  const dynEmailUs = s?.emailHref
    ? a("Email the Clinic", "email", s.emailHref)
    : ACTIONS.emailUs;
  const dynWhatsapp = s?.whatsappHref
    ? a("Chat with Clinic on WhatsApp", "whatsapp", s.whatsappHref)
    : ACTIONS.whatsapp;

  const dynContactActions: QuickAction[] = [dynCallUs, dynEmailUs, ACTIONS.book];
  const dynUnknownActions: QuickAction[] = [dynWhatsapp, ACTIONS.book, dynCallUs, dynEmailUs];
  const dynEmergencyActions: QuickAction[] = [ACTIONS.ambulance, ACTIONS.police, dynCallUs];

  switch (intent) {
    case "emergency":
      return {
        text: "\u26a0\ufe0f This chat cannot provide emergency medical assistance. Call Ambulance Nepal on 102, contact Nepal Police on 100 when appropriate, or go to the nearest emergency department immediately.",
        actions: dynEmergencyActions,
      };

    case "medical":
      return {
        text: `I cannot diagnose conditions or recommend treatment or medication. Please book a consultation with ${doctor} or contact the clinic team directly.`,
        actions: [ACTIONS.book, dynWhatsapp, dynCallUs],
      };

    case "greeting":
      return {
        text: "Namaste! How can I help you today?",
        actions: MENU_ACTIONS,
      };

    case "ayurveda":
      return {
        text: "Ayurveda is a traditional system of healthcare that considers lifestyle, diet, wellbeing, and individual needs. Neo can provide general clinic information, but cannot diagnose conditions or recommend personal treatments or medicines. For individual guidance, please book a consultation with the doctor.",
        actions: [ACTIONS.book, ACTIONS.consultation, dynWhatsapp],
      };

    case "prakriti":
      return {
        text: "Prakriti Pariksha is Dr. Bishnu Acharya\u2019s free, 6-minute Ayurvedic constitution assessment rooted in Charaka and Vagbhata \u2014 available in English and Nepali with no sign-up required. Answer 30 questions to discover your unique Vata, Pitta, and Kapha blend along with personalised diet and daily routine guidance.",
        actions: [ACTIONS.prakriti, ACTIONS.book, ACTIONS.consultation],
      };

    case "simulator":
      return {
        text: "Dr. Bishnu\u2019s Clinic is a free, browser-based interactive clinical simulation game available in English and Nepali with voice audio. Take patient histories, inspect vitals, and prescribe medications across 450+ realistic cases and 9 medical specialties. For educational simulation only \u2014 not a substitute for professional medical advice.",
        actions: [ACTIONS.simulator, ACTIONS.book, ACTIONS.contact],
      };

    case "capabilities":
      return {
        text: "I can help you book an appointment, find a specialist, check clinic hours and directions, view consultation information, visit the medicine shop, or contact the clinic team. I can also direct you to the free Prakriti Pariksha Ayurvedic constitution test or Dr. Bishnu\u2019s Clinic interactive simulation game.",
        actions: [ACTIONS.book, ACTIONS.specialists, ACTIONS.prakriti, ACTIONS.simulator],
      };

    case "thanks":
      return {
        text: "You\u2019re welcome. I\u2019m happy to help with appointments, specialists, clinic information, or contacting the clinic team.",
        actions: [ACTIONS.book, ACTIONS.specialists],
      };

    case "goodbye":
      return {
        text: "Goodbye. Take care, and contact the clinic whenever you need assistance.",
        actions: [ACTIONS.contact],
      };

    case "acknowledgement":
      return {
        text: "Great. I\u2019m here if you need help with appointments, specialists, clinic information, or contacting the clinic team.",
        actions: [ACTIONS.book, ACTIONS.specialists, dynWhatsapp],
      };

    case "clarification":
      return {
        text: "Could you tell me a little more about what you need? I can help with appointments, specialists, clinic hours, directions, consultation information, or contacting the clinic team.",
        actions: [ACTIONS.book, ACTIONS.specialists, ACTIONS.consultation, ACTIONS.contact],
      };

    case "booking":
      return {
        text: `You can book an appointment with ${doctor} online. Click below to go to the booking page and choose your preferred date and time slot.`,
        actions: [ACTIONS.book, ACTIONS.specialists, ACTIONS.contact],
      };

    case "specialists":
      return {
        text: "The clinic hosts a range of visiting specialists covering many specialisations. View the Specialists page to see who is currently available and book directly.",
        actions: [ACTIONS.specialists, ACTIONS.book, ACTIONS.contact],
      };

    case "location":
      return {
        text: `The clinic is located at ${addr}. Call or email the team for detailed directions.`,
        actions: dynContactActions,
      };

    case "hours":
      return {
        text: `The clinic is open ${hoursDays}, ${hoursTime}.`,
        actions: [ACTIONS.book, ACTIONS.contact],
      };

    case "consultation":
      return {
        text: "Consultation fees may vary depending on the specialist or service you select. Please visit the booking or specialists page for details, or contact the clinic team directly.",
        actions: [ACTIONS.book, ACTIONS.specialists, ACTIONS.contact],
      };

    case "shop":
      return {
        text: "The clinic\u2019s online shop carries a range of health products. Browse and order directly. Prescription medicines require a valid consultation.",
        actions: [ACTIONS.shop, ACTIONS.book],
      };

    case "medicineclarify":
      return {
        text: "Are you looking for the medicine shop, or do you need medical advice? I can help you visit the shop or book a consultation.",
        actions: [ACTIONS.shop, ACTIONS.book, dynWhatsapp],
      };

    case "contact":
      return {
        text: `You can reach the ${name} team through the following options:`,
        actions: dynContactActions,
      };

    case "human":
      return {
        text: `You can contact the clinic team using the options below. The team is available ${hoursDays}, ${hoursTime}.`,
        actions: [dynWhatsapp, dynCallUs, dynEmailUs, ACTIONS.book],
      };

    case "owner":
      return {
        text: `To speak with the clinic team or ${doctor}, please use the contact options below. The team is available ${hoursDays}, ${hoursTime}.`,
        actions: [dynWhatsapp, dynCallUs, dynEmailUs, ACTIONS.book],
      };

    default:
      return {
        text: "I\u2019m not able to answer that directly. You can continue with the clinic team on WhatsApp, book an appointment, or use the other contact options below.",
        actions: dynUnknownActions,
      };
  }
}
