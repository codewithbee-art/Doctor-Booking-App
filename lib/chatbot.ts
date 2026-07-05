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
  | "greeting"
  | "booking"
  | "specialists"
  | "location"
  | "hours"
  | "consultation"
  | "shop"
  | "contact"
  | "owner"
  | "unknown";

const INTENT_PATTERNS: Array<{ intent: Intent; keywords: string[] }> = [
  {
    intent: "emergency",
    keywords: [
      "emergency", "severe chest pain", "chest pain", "cannot breathe",
      "can't breathe", "cant breathe", "unconscious", "heavy bleeding",
      "bleeding heavily", "suicide", "overdose", "dying", "heart attack",
      "stroke", "not breathing", "serious injury", "life threatening",
    ],
  },
  {
    intent: "medical",
    keywords: [
      "diagnose", "diagnosis", "what disease", "what illness", "medication",
      "dosage", "dose", "prescription", "medicine for", "treatment for",
      "cure for", "symptoms of", "do i have", "am i sick", "what is wrong",
      "what's wrong", "what treatment", "what should i take",
    ],
  },
  {
    intent: "greeting",
    keywords: [
      "hello", "hi", "hey", "namaste", "good morning", "good afternoon",
      "good evening", "namaskar", "greetings", "howdy",
    ],
  },
  {
    intent: "booking",
    keywords: [
      "book", "appointment", "see doctor", "see a doctor", "checkup",
      "check up", "visit", "reserve", "book a slot", "schedule",
      "book appointment", "consult",
    ],
  },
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
  {
    intent: "location",
    keywords: [
      "location", "address", "where", "directions", "find you",
      "clinic address", "where are you", "how to reach", "map",
      "baneshwor", "get there",
    ],
  },
  {
    intent: "hours",
    keywords: [
      "hours", "opening hours", "open", "timing", "timings",
      "when are you open", "working hours", "clinic open", "close time",
      "what time",
    ],
  },
  {
    intent: "consultation",
    keywords: [
      "fee", "fees", "charge", "charges", "price", "cost", "how much",
      "rate", "rates", "consult fee", "consultation fee", "visit fee",
    ],
  },
  {
    intent: "shop",
    keywords: [
      "shop", "buy medicine", "purchase", "pharmacy", "medicines",
      "products", "order medicine", "online shop", "medicine shop",
    ],
  },
  {
    intent: "contact",
    keywords: [
      "contact", "phone", "call", "email", "reach", "message",
      "whatsapp", "talk to someone", "need help", "complaint",
      "support", "get in touch",
    ],
  },
  {
    intent: "owner",
    keywords: [
      "owner", "dr bishnu", "dr. bishnu", "doctor bishnu", "acharya",
      "management", "clinic team", "team", "human", "real person",
      "staff", "talk to owner",
    ],
  },
];

function detectIntent(input: string): Intent {
  const lower = input.toLowerCase().trim();
  for (const { intent, keywords } of INTENT_PATTERNS) {
    if (keywords.some((kw) => lower.includes(kw))) return intent;
  }
  return "unknown";
}

/* ---- Public response functions ---- */

export function getWelcomeMessage(): BotResponse {
  return {
    text: `Namaste! I\u2019m Nova, the clinic assistant. I can help you book an appointment, find a specialist, check clinic information, or contact the clinic team.`,
    actions: MENU_ACTIONS,
  };
}

export function getBotResponse(input: string): BotResponse {
  const intent = detectIntent(input);

  switch (intent) {
    case "emergency":
      return {
        text: "\u26a0\ufe0f This chat cannot provide emergency medical assistance. Call Ambulance Nepal on 102, contact Nepal Police on 100 when appropriate, or go to the nearest emergency department immediately.",
        actions: EMERGENCY_ACTIONS,
      };

    case "medical":
      return {
        text: `I cannot diagnose conditions or recommend treatment or medication. Please book a consultation with ${CLINIC_INFO.doctor} or contact the clinic team directly.`,
        actions: [ACTIONS.book, ACTIONS.whatsapp, ACTIONS.callUs],
      };

    case "greeting":
      return {
        text: "Namaste! How can I help you today?",
        actions: MENU_ACTIONS,
      };

    case "booking":
      return {
        text: `You can book an appointment with ${CLINIC_INFO.doctor} online. Click below to go to the booking page and choose your preferred date and time slot.`,
        actions: [ACTIONS.book, ACTIONS.specialists, ACTIONS.contact],
      };

    case "specialists":
      return {
        text: "The clinic hosts a range of visiting specialists covering many specialisations. View the Specialists page to see who is currently available and book directly.",
        actions: [ACTIONS.specialists, ACTIONS.book, ACTIONS.contact],
      };

    case "location":
      return {
        text: `The clinic is located at ${CLINIC_INFO.address}. Call or email the team for detailed directions.`,
        actions: CONTACT_ACTIONS,
      };

    case "hours":
      return {
        text: `The clinic is open ${CLINIC_INFO.hoursDays}, ${CLINIC_INFO.hoursTime}.`,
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

    case "contact":
      return {
        text: `You can reach the ${CLINIC_INFO.name} team through the following options:`,
        actions: CONTACT_ACTIONS,
      };

    case "owner":
      return {
        text: `To speak with the clinic team or ${CLINIC_INFO.doctor}, please use the contact options below. The team is available ${CLINIC_INFO.hoursDays}, ${CLINIC_INFO.hoursTime}.`,
        actions: CONTACT_ACTIONS,
      };

    default:
      return {
        text: "I\u2019m not able to answer that directly. You can continue with the clinic team on WhatsApp, book an appointment, or use the other contact options below.",
        actions: UNKNOWN_ACTIONS,
      };
  }
}
