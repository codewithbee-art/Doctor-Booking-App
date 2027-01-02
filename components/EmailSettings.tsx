"use client";

import { useState, useEffect, useCallback } from "react";
import { adminFetch } from "@/lib/adminFetch";

interface EmailSettingsData {
  email_sender_name: string;
  email_reply_to: string;
  notify_patient_booking: boolean;
  notify_patient_specialist: boolean;
  notify_patient_order: boolean;
}

const EMPTY: EmailSettingsData = {
  email_sender_name: "Dr. Bishnu Acharya Clinic",
  email_reply_to: "",
  notify_patient_booking: true,
  notify_patient_specialist: true,
  notify_patient_order: true,
};

function Toggle({
  id,
  value,
  onChange,
}: {
  id: string;
  value: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <button
      type="button"
      id={id}
      onClick={() => onChange(!value)}
      className={`relative inline-flex h-6 w-11 flex-shrink-0 rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-primary focus:ring-offset-2 ${
        value ? "bg-primary" : "bg-slate-200"
      }`}
      role="switch"
      aria-checked={value}
    >
      <span
        className={`inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
          value ? "translate-x-5" : "translate-x-0"
        }`}
      />
    </button>
  );
}

export default function EmailSettings() {
  const [form, setForm] = useState<EmailSettingsData>(EMPTY);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ text: string; type: "success" | "error" } | null>(null);

  // Test email state
  const [testEmail, setTestEmail] = useState("");
  const [sending, setSending] = useState(false);
  const [testMsg, setTestMsg] = useState<{ text: string; type: "success" | "error" } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminFetch("/api/admin/settings/email");
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Failed to load.");
      setForm({ ...EMPTY, ...json.settings });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load email settings.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  function setBool<K extends keyof EmailSettingsData>(key: K, value: boolean) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setMsg(null);
    try {
      const res = await adminFetch("/api/admin/settings/email", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Save failed.");
      setForm({ ...EMPTY, ...json.settings });
      setMsg({ text: "Email settings saved successfully.", type: "success" });
    } catch (e) {
      setMsg({ text: e instanceof Error ? e.message : "Save failed.", type: "error" });
    } finally {
      setSaving(false);
    }
  }

  async function handleSendTest(e: React.FormEvent) {
    e.preventDefault();
    setSending(true);
    setTestMsg(null);
    try {
      const res = await adminFetch("/api/admin/settings/email/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ toEmail: testEmail }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Failed to send test email.");
      setTestMsg({ text: `Test email sent to ${testEmail}. Check your inbox.`, type: "success" });
    } catch (e) {
      setTestMsg({ text: e instanceof Error ? e.message : "Send failed.", type: "error" });
    } finally {
      setSending(false);
    }
  }

  if (loading) {
    return (
      <div className="flex justify-center py-12">
        <div className="h-7 w-7 animate-spin rounded-full border-4 border-primary border-t-transparent" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
        {error}{" "}
        <button onClick={load} className="underline font-medium">Retry</button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <form onSubmit={handleSave} className="space-y-6">
        {/* ── Sender Identity ────────────────────────────────── */}
        <section className="space-y-4">
          <h3 className="text-sm font-semibold text-slate-700 uppercase tracking-wide">Sender Identity</h3>
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs text-slate-500">
            The sending email address (e.g. <code className="bg-white px-1 rounded">doctor@mail.drbishnuacharya.com</code>) is
            set via the <code className="bg-white px-1 rounded">EMAIL_FROM</code> environment variable and cannot be changed
            here. You can customize the display name and reply-to address below.
          </div>

          <div>
            <label htmlFor="email_sender_name" className="block text-sm font-medium text-slate-700 mb-1">
              Sender Display Name <span className="text-red-500">*</span>
            </label>
            <input
              id="email_sender_name"
              type="text"
              value={form.email_sender_name}
              onChange={(e) => setForm((p) => ({ ...p, email_sender_name: e.target.value }))}
              placeholder="Dr. Bishnu Acharya Clinic"
              className="block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
            />
            <p className="mt-1 text-xs text-slate-400">
              Triggered when / Used for: Displayed as the &quot;From&quot; name in all outgoing emails (bookings, orders, specialist bookings)
            </p>
          </div>

          <div>
            <label htmlFor="email_reply_to" className="block text-sm font-medium text-slate-700 mb-1">
              Reply-To Address
            </label>
            <input
              id="email_reply_to"
              type="email"
              value={form.email_reply_to}
              onChange={(e) => setForm((p) => ({ ...p, email_reply_to: e.target.value }))}
              placeholder="dr.bishnuacharya.np@gmail.com"
              className="block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
            />
            <p className="mt-1 text-xs text-slate-400">
              Used for: When patients reply to their confirmation email, the reply goes here instead of the no-reply sender address. Leave blank to use the <code className="bg-slate-100 px-1 rounded">CLINIC_REPLY_TO_EMAIL</code> env var.
            </p>
          </div>
        </section>

        {/* ── Patient Email Notifications ───────────────────── */}
        <section className="space-y-4">
          <h3 className="text-sm font-semibold text-slate-700 uppercase tracking-wide">Patient Confirmation Emails</h3>
          <p className="text-xs text-slate-500">
            Control whether patients receive an email confirmation after each event. Disabling saves email quota but
            patients will not receive booking or order confirmations.
          </p>

          <div className="space-y-3">
            <div className="flex items-start gap-3">
              <Toggle
                id="notify_patient_booking"
                value={form.notify_patient_booking}
                onChange={(v) => setBool("notify_patient_booking", v)}
              />
              <div>
                <label htmlFor="notify_patient_booking" className="text-sm font-medium text-slate-700 cursor-pointer">
                  Regular &amp; Counselling Booking Confirmation
                  {!form.notify_patient_booking && (
                    <span className="ml-2 text-xs text-red-500 font-normal">(disabled)</span>
                  )}
                </label>
                <p className="mt-0.5 text-xs text-slate-400">
                  Triggered when: Patient books a regular or private counselling appointment via the online booking form
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <Toggle
                id="notify_patient_specialist"
                value={form.notify_patient_specialist}
                onChange={(v) => setBool("notify_patient_specialist", v)}
              />
              <div>
                <label htmlFor="notify_patient_specialist" className="text-sm font-medium text-slate-700 cursor-pointer">
                  Specialist Booking Confirmation
                  {!form.notify_patient_specialist && (
                    <span className="ml-2 text-xs text-red-500 font-normal">(disabled)</span>
                  )}
                </label>
                <p className="mt-0.5 text-xs text-slate-400">
                  Triggered when: Patient books an appointment with a visiting specialist
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <Toggle
                id="notify_patient_order"
                value={form.notify_patient_order}
                onChange={(v) => setBool("notify_patient_order", v)}
              />
              <div>
                <label htmlFor="notify_patient_order" className="text-sm font-medium text-slate-700 cursor-pointer">
                  Shop Order Confirmation
                  {!form.notify_patient_order && (
                    <span className="ml-2 text-xs text-red-500 font-normal">(disabled)</span>
                  )}
                </label>
                <p className="mt-0.5 text-xs text-slate-400">
                  Triggered when: Customer places an order through the online medicine shop
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* ── Feedback & Save ──────────────────────────────────── */}
        {msg && (
          <div
            className={`rounded-lg border px-4 py-3 text-sm ${
              msg.type === "success"
                ? "border-green-200 bg-green-50 text-green-700"
                : "border-red-200 bg-red-50 text-red-700"
            }`}
          >
            {msg.text}
          </div>
        )}

        <div className="flex items-center gap-3 pt-2">
          <button
            type="submit"
            disabled={saving}
            className="rounded-lg bg-primary px-5 py-2 text-sm font-semibold text-white hover:bg-primary/90 disabled:opacity-60 transition-colors"
          >
            {saving ? "Saving…" : "Save Email Settings"}
          </button>
          <button
            type="button"
            onClick={load}
            className="rounded-lg border border-slate-300 px-5 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
          >
            Discard
          </button>
        </div>
      </form>

      {/* ── Send Test Email ──────────────────────────────────── */}
      <section className="space-y-4 rounded-lg border border-blue-200 bg-blue-50 p-5">
        <div>
          <h3 className="text-sm font-semibold text-blue-800 uppercase tracking-wide">Send Test Email</h3>
          <p className="mt-1 text-xs text-blue-600">
            Verify that your Resend configuration is working. The test email will use your currently
            saved sender name and reply-to address.
          </p>
        </div>

        <form onSubmit={handleSendTest} className="flex items-end gap-3">
          <div className="flex-1">
            <label htmlFor="test_email" className="block text-sm font-medium text-blue-800 mb-1">
              Send test to
            </label>
            <input
              id="test_email"
              type="email"
              value={testEmail}
              onChange={(e) => setTestEmail(e.target.value)}
              placeholder="yourname@example.com"
              required
              className="block w-full rounded-lg border border-blue-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
            />
          </div>
          <button
            type="submit"
            disabled={sending || !testEmail}
            className="rounded-lg bg-blue-600 px-5 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60 transition-colors whitespace-nowrap"
          >
            {sending ? "Sending…" : "Send Test"}
          </button>
        </form>

        {testMsg && (
          <div
            className={`rounded-lg border px-4 py-3 text-sm ${
              testMsg.type === "success"
                ? "border-green-200 bg-green-50 text-green-700"
                : "border-red-200 bg-red-50 text-red-700"
            }`}
          >
            {testMsg.text}
          </div>
        )}
      </section>
    </div>
  );
}
