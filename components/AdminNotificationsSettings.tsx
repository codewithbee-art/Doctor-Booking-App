"use client";

import { useState, useEffect, useCallback } from "react";
import { adminFetch } from "@/lib/adminFetch";

interface AdminNotificationsData {
  admin_alert_emails: string;
  notify_admin_booking: boolean;
  notify_admin_late_phone: boolean;
  notify_admin_specialist: boolean;
  notify_admin_order: boolean;
  notify_admin_low_stock: boolean;
}

const EMPTY: AdminNotificationsData = {
  admin_alert_emails: "",
  notify_admin_booking: true,
  notify_admin_late_phone: true,
  notify_admin_specialist: true,
  notify_admin_order: true,
  notify_admin_low_stock: true,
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

export default function AdminNotificationsSettings() {
  const [form, setForm] = useState<AdminNotificationsData>(EMPTY);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ text: string; type: "success" | "error" } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminFetch("/api/admin/settings/notifications");
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Failed to load.");
      setForm({ ...EMPTY, ...json.settings });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load notification settings.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  function setBool<K extends keyof AdminNotificationsData>(key: K, value: boolean) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setMsg(null);
    try {
      const res = await adminFetch("/api/admin/settings/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Save failed.");
      setForm({ ...EMPTY, ...json.settings });
      setMsg({ text: "Notification settings saved successfully.", type: "success" });
    } catch (e) {
      setMsg({ text: e instanceof Error ? e.message : "Save failed.", type: "error" });
    } finally {
      setSaving(false);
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
    <form onSubmit={handleSave} className="space-y-6">
      {/* ── Admin Alert Recipients ───────────────────────────── */}
      <section className="space-y-4">
        <h3 className="text-sm font-semibold text-slate-700 uppercase tracking-wide">Alert Recipients</h3>
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs text-slate-500">
          Enter one or more email addresses separated by commas. All enabled notifications below will be sent to
          every address in this list. If left blank, the system falls back to the{" "}
          <code className="bg-white px-1 rounded">ADMIN_NOTIFICATION_EMAIL</code> environment variable.
        </div>

        <div>
          <label htmlFor="admin_alert_emails" className="block text-sm font-medium text-slate-700 mb-1">
            Admin Alert Email(s)
          </label>
          <textarea
            id="admin_alert_emails"
            value={form.admin_alert_emails}
            onChange={(e) => setForm((p) => ({ ...p, admin_alert_emails: e.target.value }))}
            rows={2}
            placeholder="dr.bishnuacharya.np@gmail.com, receptionist@example.com"
            className="block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
          />
          <p className="mt-1 text-xs text-slate-400">
            Used for: Receiving new booking, order, and low-stock alert emails. Changes take effect immediately — no server restart needed.
          </p>
        </div>
      </section>

      {/* ── Booking Notifications ────────────────────────────── */}
      <section className="space-y-4">
        <h3 className="text-sm font-semibold text-slate-700 uppercase tracking-wide">Booking Notifications</h3>

        <div className="space-y-3">
          <div className="flex items-start gap-3">
            <Toggle
              id="notify_admin_booking"
              value={form.notify_admin_booking}
              onChange={(v) => setBool("notify_admin_booking", v)}
            />
            <div>
              <label htmlFor="notify_admin_booking" className="text-sm font-medium text-slate-700 cursor-pointer">
                New Booking Alert
                {!form.notify_admin_booking && (
                  <span className="ml-2 text-xs text-red-500 font-normal">(disabled)</span>
                )}
              </label>
              <p className="mt-0.5 text-xs text-slate-400">
                Triggered when: A regular or counselling appointment is booked online (excluding last-minute phone bookings)
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3">
            <Toggle
              id="notify_admin_late_phone"
              value={form.notify_admin_late_phone}
              onChange={(v) => setBool("notify_admin_late_phone", v)}
            />
            <div>
              <label htmlFor="notify_admin_late_phone" className="text-sm font-medium text-slate-700 cursor-pointer">
                Last-Minute Phone Booking Alert
                {!form.notify_admin_late_phone && (
                  <span className="ml-2 text-xs text-red-500 font-normal">(disabled)</span>
                )}
              </label>
              <p className="mt-0.5 text-xs text-slate-400">
                Triggered when: A booking is made in the last &lt;10 min window and auto-switched to phone/call mode — typically requires immediate doctor attention
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3">
            <Toggle
              id="notify_admin_specialist"
              value={form.notify_admin_specialist}
              onChange={(v) => setBool("notify_admin_specialist", v)}
            />
            <div>
              <label htmlFor="notify_admin_specialist" className="text-sm font-medium text-slate-700 cursor-pointer">
                New Specialist Booking Alert
                {!form.notify_admin_specialist && (
                  <span className="ml-2 text-xs text-red-500 font-normal">(disabled)</span>
                )}
              </label>
              <p className="mt-0.5 text-xs text-slate-400">
                Triggered when: A patient books an appointment with a visiting specialist
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* ── Shop Notifications ───────────────────────────────── */}
      <section className="space-y-4">
        <h3 className="text-sm font-semibold text-slate-700 uppercase tracking-wide">Shop Notifications</h3>

        <div className="space-y-3">
          <div className="flex items-start gap-3">
            <Toggle
              id="notify_admin_order"
              value={form.notify_admin_order}
              onChange={(v) => setBool("notify_admin_order", v)}
            />
            <div>
              <label htmlFor="notify_admin_order" className="text-sm font-medium text-slate-700 cursor-pointer">
                New Shop Order Alert
                {!form.notify_admin_order && (
                  <span className="ml-2 text-xs text-red-500 font-normal">(disabled)</span>
                )}
              </label>
              <p className="mt-0.5 text-xs text-slate-400">
                Triggered when: A customer places an order through the online medicine shop
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3">
            <Toggle
              id="notify_admin_low_stock"
              value={form.notify_admin_low_stock}
              onChange={(v) => setBool("notify_admin_low_stock", v)}
            />
            <div>
              <label htmlFor="notify_admin_low_stock" className="text-sm font-medium text-slate-700 cursor-pointer">
                Low / Out-of-Stock Alert
                {!form.notify_admin_low_stock && (
                  <span className="ml-2 text-xs text-red-500 font-normal">(disabled)</span>
                )}
              </label>
              <p className="mt-0.5 text-xs text-slate-400">
                Triggered when: An order causes one or more products to drop to low-stock or out-of-stock level.
                A separate alert email lists affected products and remaining quantities.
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
          {saving ? "Saving…" : "Save Notification Settings"}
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
  );
}
