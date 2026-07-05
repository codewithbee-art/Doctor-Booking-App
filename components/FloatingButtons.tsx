"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import ClinicChatbot from "@/components/ClinicChatbot";

/* ------------------------------------------------------------------ */
/*  Greeting pool — deterministic, approved list only                  */
/* ------------------------------------------------------------------ */

const GREETINGS = [
  "Hi, I\u2019m Nova, your clinic assistant. How can I help you today?",
  "Namaste! Need help booking an appointment?",
  "Looking for a specialist? I can help you find the right service.",
  "Have a clinic question? Ask Nova.",
  "Need help contacting the clinic team?",
  "I can help with appointments, specialists, clinic hours and directions.",
] as const;

const REMINDER =
  "I\u2019m here if you need help finding an appointment, specialist or clinic information.";

/* ------------------------------------------------------------------ */
/*  Session-storage keys                                                */
/* ------------------------------------------------------------------ */

const SS = {
  greeting:        "nova_greeting",
  greetingShown:   "nova_greeting_shown",
  reminderShown:   "nova_reminder_shown",
  opened:          "nova_opened",
  dismissed:       "nova_greeting_dismissed",
} as const;

const LS_LAST_IDX = "nova_last_idx";

/* ---- Reminder timing ---- */
const REMINDER_INITIAL  = 150_000; // 2.5 min
const REMINDER_RETRY    =  25_000; // 25 s between retries
const REMINDER_EXPIRY   = 600_000; // stop after 10 min from mount

/* ------------------------------------------------------------------ */
/*  Helpers                                                             */
/* ------------------------------------------------------------------ */

function ssGet(k: string): string | null {
  try { return sessionStorage.getItem(k); } catch { return null; }
}
function ssSet(k: string, v: string): void {
  try { sessionStorage.setItem(k, v); } catch { /* noop */ }
}

function pickGreeting(): string {
  try {
    const stored = sessionStorage.getItem(SS.greeting);
    if (stored && (GREETINGS as readonly string[]).includes(stored)) return stored;

    let lastIdx = -1;
    try { lastIdx = Number(localStorage.getItem(LS_LAST_IDX) ?? "-1"); } catch { /* noop */ }

    let idx: number;
    do { idx = Math.floor(Math.random() * GREETINGS.length); }
    while (idx === lastIdx && GREETINGS.length > 1);

    try { localStorage.setItem(LS_LAST_IDX, String(idx)); } catch { /* noop */ }
    const picked = GREETINGS[idx];
    sessionStorage.setItem(SS.greeting, picked);
    return picked;
  } catch {
    return GREETINGS[0];
  }
}

/* ------------------------------------------------------------------ */
/*  Bot icon — shared between launcher (closed) and panel header       */
/* ------------------------------------------------------------------ */

function BotIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 2v3" />
      <path d="M6 5h12a2 2 0 012 2v10a2 2 0 01-2 2H6a2 2 0 01-2-2V7a2 2 0 012-2z" />
      <circle cx="9" cy="11" r="1" fill="currentColor" stroke="none" />
      <circle cx="15" cy="11" r="1" fill="currentColor" stroke="none" />
      <path d="M9 15h6" />
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/*  Component                                                           */
/* ------------------------------------------------------------------ */

export default function FloatingButtons() {
  const [chatOpen,   setChatOpen]   = useState(false);
  const [showBubble, setShowBubble] = useState(false);
  const [bubbleText, setBubbleText] = useState("");
  const [hasBadge,   setHasBadge]   = useState(false);
  const [pinging,    setPinging]    = useState(false);

  const [prefersRM] = useState<boolean>(() =>
    typeof window !== "undefined"
      ? window.matchMedia("(prefers-reduced-motion: reduce)").matches
      : false,
  );

  /* ---- Open Nova -------------------------------------------------- */
  const openChat = useCallback(() => {
    setChatOpen(true);
    setShowBubble(false);
    setHasBadge(false);
    setPinging(false);
    ssSet(SS.opened, "1");
  }, []);

  /* ---- Dismiss bubble only ---------------------------------------- */
  const dismissBubble = useCallback(() => {
    setShowBubble(false);
    setPinging(false);
    ssSet(SS.dismissed, "1");
  }, []);

  /* ---- Toggle launcher -------------------------------------------- */
  const toggleChat = useCallback(() => {
    if (chatOpen) { setChatOpen(false); } else { openChat(); }
  }, [chatOpen, openChat]);

  /* ---- Initial greeting sequence (no greeting during first 10 s) -- */
  useEffect(() => {
    if (ssGet(SS.opened) === "1") return;

    const greeting = pickGreeting();
    setBubbleText(greeting);
    setHasBadge(true);

    if (ssGet(SS.greetingShown) === "1") return;

    let hideTimer: ReturnType<typeof setTimeout> | undefined;
    const showTimer = setTimeout(() => {
      if (ssGet(SS.opened) === "1") return;
      setShowBubble(true);
      if (!prefersRM) setPinging(true);
      ssSet(SS.greetingShown, "1");
      hideTimer = setTimeout(() => {
        setShowBubble(false);
        setPinging(false);
      }, 7500);
    }, 11_000);

    return () => {
      clearTimeout(showTimer);
      if (hideTimer !== undefined) clearTimeout(hideTimer);
    };
  }, [prefersRM]);

  /* ---- One reminder — deferred if tab hidden or form is focused ---- */
  useEffect(() => {
    if (ssGet(SS.opened) === "1") return;
    if (ssGet(SS.reminderShown) === "1") return;

    const mountedAt = Date.now();
    let hideTimer: ReturnType<typeof setTimeout> | undefined;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;

    function tryShow() {
      retryTimer = undefined;
      if (ssGet(SS.opened) === "1") return;
      if (ssGet(SS.reminderShown) === "1") return;
      if (Date.now() - mountedAt > REMINDER_EXPIRY) return;

      const el = document.activeElement;
      const formBusy =
        el instanceof HTMLInputElement ||
        el instanceof HTMLTextAreaElement ||
        el instanceof HTMLSelectElement;

      if (document.hidden || formBusy) {
        retryTimer = setTimeout(tryShow, REMINDER_RETRY);
        return;
      }

      setBubbleText(REMINDER);
      setShowBubble(true);
      ssSet(SS.reminderShown, "1");
      hideTimer = setTimeout(() => setShowBubble(false), 8000);
    }

    const initialTimer = setTimeout(tryShow, REMINDER_INITIAL);

    return () => {
      clearTimeout(initialTimer);
      if (retryTimer !== undefined) clearTimeout(retryTimer);
      if (hideTimer !== undefined) clearTimeout(hideTimer);
    };
  }, []);

  /* ----------------------------------------------------------------- */
  /*  Render                                                             */
  /* ----------------------------------------------------------------- */

  return (
    <>
      <ClinicChatbot isOpen={chatOpen} onClose={() => setChatOpen(false)} />

      <div className="fixed bottom-6 right-6 z-40 flex flex-col items-end gap-3">

        {/* ---- Proactive greeting / reminder bubble ---- */}
        {showBubble && (
          <div
            role="status"
            aria-live="polite"
            className="relative mb-1 max-w-[220px]"
          >
            {/* Main area — a real button that opens Nova */}
            <button
              onClick={openChat}
              aria-label={`Nova says: ${bubbleText}. Click to open.`}
              className="block w-full rounded-2xl rounded-br-sm border border-gray-200 bg-white px-4 py-3 text-left shadow-lg focus:outline-none focus:ring-2 focus:ring-emerald-400"
            >
              <p className="pr-5 font-body text-sm leading-relaxed text-gray-800">
                {bubbleText}
              </p>
            </button>

            {/* Dismiss — sibling of the main button, not nested inside it */}
            <button
              onClick={dismissBubble}
              aria-label="Dismiss message"
              className="absolute right-2 top-2 rounded p-0.5 text-gray-400 hover:text-gray-600 focus:outline-none focus:ring-1 focus:ring-emerald-400"
            >
              <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>

            {/* Tail pointing toward launcher */}
            <span
              aria-hidden="true"
              className="absolute -bottom-2 right-5 h-0 w-0 border-l-8 border-r-8 border-t-8 border-l-transparent border-r-transparent border-t-white"
            />
          </div>
        )}

        {/* ---- Nova launcher ---- */}
        <div className="group relative">
          <button
            onClick={toggleChat}
            aria-label={
              chatOpen
                ? "Close Nova"
                : hasBadge
                  ? "Open Nova clinic assistant, 1 unread message"
                  : "Open Nova clinic assistant"
            }
            aria-expanded={chatOpen}
            aria-controls="clinic-chatbot"
            className="flex h-12 items-center gap-2 rounded-full bg-emerald-600 px-3 shadow-lg transition-all duration-300 hover:pr-4 hover:shadow-xl focus:outline-none focus:ring-2 focus:ring-emerald-400 focus:ring-offset-2"
          >
            {chatOpen ? (
              <svg className="h-6 w-6 shrink-0 text-white" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
            ) : (
              <BotIcon className="h-6 w-6 shrink-0 text-white" />
            )}
            <span className="hidden max-w-0 overflow-hidden whitespace-nowrap text-sm font-semibold text-white transition-all duration-300 group-hover:block group-hover:max-w-[120px]">
              {chatOpen ? "Close" : "Nova"}
            </span>
          </button>

          {/* Unread badge — cleared only when Nova is opened */}
          {hasBadge && !chatOpen && (
            <span className="pointer-events-none absolute -right-1 -top-1">
              {pinging && (
                <span
                  aria-hidden="true"
                  className="absolute inline-flex h-5 w-5 animate-ping rounded-full bg-red-400 opacity-75"
                />
              )}
              <span
                aria-hidden="true"
                className="relative flex h-5 w-5 items-center justify-center rounded-full bg-red-500 font-body text-[10px] font-bold text-white"
              >
                1
              </span>
            </span>
          )}
        </div>

        {/* ---- Doctor Portal ---- */}
        <Link
          href="/admin/login"
          className="group hidden h-12 items-center gap-2 rounded-full bg-primary-dark px-3 shadow-lg transition-all duration-300 hover:pr-4 hover:shadow-xl focus:outline-none focus:ring-2 focus:ring-primary focus:ring-offset-2 md:flex"
          aria-label="Doctor Portal"
        >
          <svg className="h-6 w-6 shrink-0 text-white" fill="none" stroke="currentColor" strokeWidth={1.5} viewBox="0 0 24 24" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 10.5V6.75a4.5 4.5 0 10-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 002.25-2.25v-6.75a2.25 2.25 0 00-2.25-2.25H6.75a2.25 2.25 0 00-2.25 2.25v6.75a2.25 2.25 0 002.25 2.25z" />
          </svg>
          <span className="hidden max-w-0 overflow-hidden whitespace-nowrap transition-all duration-300 group-hover:block group-hover:max-w-[140px]">
            <span className="text-sm font-semibold text-white">Doctor Portal</span>
          </span>
        </Link>

      </div>
    </>
  );
}
