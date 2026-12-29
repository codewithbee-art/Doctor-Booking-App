"use client";

import { useState, useRef, useEffect, useCallback } from "react";
import {
  type ChatMessage,
  type QuickAction,
  getBotResponse,
  getWelcomeMessage,
} from "@/lib/chatbot";
import { usePublicSettings } from "@/lib/usePublicSettings";
import { deriveHrefs } from "@/lib/publicSettings";

const MAX_INPUT = 300;

let _counter = 0;
function nextId() {
  return String(++_counter);
}

function makeMsg(
  role: "user" | "assistant",
  text: string,
  actions?: QuickAction[]
): ChatMessage {
  return { id: nextId(), role, text, actions, timestamp: Date.now() };
}

interface Props {
  isOpen: boolean;
  onClose: () => void;
}

export default function ClinicChatbot({ isOpen, onClose }: Props) {
  const { settings } = usePublicSettings();
  const { phoneHref, emailHref, whatsappHref } = deriveHrefs(settings);
  // Keep a ref so sendMessage's useCallback can read the latest value
  // without being listed as a dependency (avoids stale-closure lint warning).
  const chatbotSettingsRef = useRef({
    clinic_name:  settings.clinic_name,
    doctor_name:  settings.doctor_name,
    address:      settings.address,
    hours_days:   settings.hours_days,
    hours_time:   settings.hours_time,
    phone:        settings.phone,
    phoneHref,
    emailHref,
    whatsappHref,
  });
  chatbotSettingsRef.current = {
    clinic_name:  settings.clinic_name,
    doctor_name:  settings.doctor_name,
    address:      settings.address,
    hours_days:   settings.hours_days,
    hours_time:   settings.hours_time,
    phone:        settings.phone,
    phoneHref,
    emailHref,
    whatsappHref,
  };

  const welcome = getWelcomeMessage();
  const [messages, setMessages] = useState<ChatMessage[]>(() => [
    makeMsg("assistant", welcome.text, welcome.actions),
  ]);
  const [inputText, setInputText] = useState("");
  const [responding, setResponding] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      messagesEndRef.current?.scrollIntoView({ behavior: "instant" });
      const t = setTimeout(() => inputRef.current?.focus(), 80);
      return () => clearTimeout(t);
    }
  }, [isOpen]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, responding]);

  const sendMessage = useCallback(
    (text: string) => {
      const trimmed = text.trim();
      if (!trimmed || responding) return;

      setMessages((prev) => [...prev, makeMsg("user", trimmed)]);
      setInputText("");
      setResponding(true);

      const timer = setTimeout(() => {
        const response = getBotResponse(trimmed, chatbotSettingsRef.current);
        setMessages((prev) => [
          ...prev,
          makeMsg("assistant", response.text, response.actions),
        ]);
        setResponding(false);
      }, 350);

      return () => clearTimeout(timer);
    },
    [responding]
  );

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendMessage(inputText);
    }
  };

  const handleActionClick = (action: QuickAction) => {
    if (!action.href) {
      sendMessage(action.label);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      id="clinic-chatbot"
      role="dialog"
      aria-modal="true"
      aria-label="Neo clinic assistant"
      className="fixed bottom-36 right-4 z-50 flex w-[calc(100vw-2rem)] max-w-sm flex-col rounded-2xl border border-border bg-white shadow-2xl sm:right-6"
      style={{ height: "min(480px, calc(100vh - 180px))" }}
    >
      {/* ---- Header ---- */}
      <div className="flex shrink-0 items-center justify-between rounded-t-2xl bg-primary px-4 py-3">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/20">
            <svg
              className="h-4 w-4 text-white"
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
          </div>
          <div>
            <p className="font-body text-sm font-bold leading-none text-white">
              Neo — Clinic Assistant
            </p>
            <p className="mt-0.5 font-body text-xs text-white/70">{settings.clinic_name}</p>
          </div>
        </div>
        <button
          onClick={onClose}
          aria-label="Close Neo"
          className="rounded-lg p-1 text-white/70 transition-colors hover:bg-white/10 hover:text-white focus:outline-none focus:ring-2 focus:ring-white/50"
        >
          <svg
            className="h-5 w-5"
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>
      </div>

      {/* ---- Privacy notice ---- */}
      <div className="shrink-0 border-b border-amber-100 bg-amber-50 px-4 py-2 space-y-0.5">
        <p className="font-body text-xs text-amber-700">
          Please do not share private medical or identification information in this chat.
        </p>
        <p className="font-body text-xs text-amber-600">
          WhatsApp opens outside this website. Share only the information you are comfortable providing.
        </p>
      </div>

      {/* ---- Messages ---- */}
      <div
        className="flex-1 overflow-y-auto px-4 py-3"
        aria-live="polite"
        aria-label="Chat messages"
      >
        <div className="space-y-3">
          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}
            >
              <div
                className={`flex max-w-[87%] flex-col gap-1.5 ${
                  msg.role === "user" ? "items-end" : "items-start"
                }`}
              >
                <div
                  className={`rounded-2xl px-3 py-2 font-body text-sm leading-relaxed ${
                    msg.role === "user"
                      ? "rounded-br-sm bg-primary text-white"
                      : "rounded-bl-sm bg-bg-light text-text-primary"
                  }`}
                >
                  {msg.text}
                </div>

                {msg.actions && msg.actions.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {msg.actions.map((action) =>
                      action.href ? (
                        <a
                          key={action.label}
                          href={action.href}
                          target={
                            action.href.startsWith("/") ? undefined : "_blank"
                          }
                          rel={
                            action.href.startsWith("/")
                              ? undefined
                              : "noopener noreferrer"
                          }
                          className="inline-flex items-center rounded-full border border-primary bg-white px-2.5 py-1 font-body text-xs font-semibold text-primary transition-colors hover:bg-primary/5 focus:outline-none focus:ring-2 focus:ring-primary focus:ring-offset-1"
                        >
                          {action.label}
                        </a>
                      ) : (
                        <button
                          key={action.label}
                          onClick={() => handleActionClick(action)}
                          disabled={responding}
                          className="inline-flex items-center rounded-full border border-primary bg-white px-2.5 py-1 font-body text-xs font-semibold text-primary transition-colors hover:bg-primary/5 focus:outline-none focus:ring-2 focus:ring-primary focus:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {action.label}
                        </button>
                      )
                    )}
                  </div>
                )}
              </div>
            </div>
          ))}

          {responding && (
            <div className="flex justify-start">
              <div className="rounded-2xl rounded-bl-sm bg-bg-light px-3 py-2.5">
                <span className="flex items-center gap-1" aria-label="Typing…">
                  <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-text-secondary/50 [animation-delay:0ms]" />
                  <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-text-secondary/50 [animation-delay:150ms]" />
                  <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-text-secondary/50 [animation-delay:300ms]" />
                </span>
              </div>
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>
      </div>

      {/* ---- Input ---- */}
      <div className="shrink-0 border-t border-border px-3 py-3">
        <div className="flex items-center gap-2">
          <input
            ref={inputRef}
            type="text"
            value={inputText}
            onChange={(e) => setInputText(e.target.value.slice(0, MAX_INPUT))}
            onKeyDown={handleKeyDown}
            placeholder="Type a message\u2026"
            aria-label="Chat message input"
            disabled={responding}
            className="min-w-0 flex-1 rounded-full border border-border bg-slate-50 px-4 py-2 font-body text-sm text-text-primary placeholder:text-text-secondary/60 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary disabled:opacity-50"
          />
          <button
            onClick={() => sendMessage(inputText)}
            disabled={!inputText.trim() || responding}
            aria-label="Send message"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary text-white transition-colors hover:bg-primary-dark focus:outline-none focus:ring-2 focus:ring-primary focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <svg
              className="h-4 w-4"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M6 12L3.269 3.126A59.768 59.768 0 0121.485 12 59.77 59.77 0 013.269 20.876L5.999 12zm0 0h7.5"
              />
            </svg>
          </button>
        </div>
      </div>
    </div>
  );
}
