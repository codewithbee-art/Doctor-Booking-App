"use client";

import { useState, useEffect, useCallback } from "react";
import { adminFetch } from "@/lib/adminFetch";

interface ShopSettingsData {
  shop_name: string;
  shop_notice_enabled: boolean;
  shop_notice_message: string;
  shop_orders_paused: boolean;
  shop_closed_message: string;
  default_delivery_fee: number | null;
  delivery_fee_note: string;
  min_delivery_order_amount: number;
  low_stock_threshold: number;
}

const EMPTY: ShopSettingsData = {
  shop_name: "",
  shop_notice_enabled: false,
  shop_notice_message: "",
  shop_orders_paused: false,
  shop_closed_message: "",
  default_delivery_fee: null,
  delivery_fee_note: "",
  min_delivery_order_amount: 0,
  low_stock_threshold: 5,
};

export default function ShopSettings() {
  const [form, setForm] = useState<ShopSettingsData>(EMPTY);
  const [deliveryFeeInput, setDeliveryFeeInput] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ text: string; type: "success" | "error" } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminFetch("/api/admin/settings/shop");
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Failed to load.");
      const s: ShopSettingsData = { ...EMPTY, ...json.settings };
      setForm(s);
      // Represent the delivery fee field: null→blank, 0→"0", positive→number string
      setDeliveryFeeInput(s.default_delivery_fee === null ? "" : String(s.default_delivery_fee));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load shop settings.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  function setStr<K extends keyof ShopSettingsData>(key: K, value: string) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }
  function setBool<K extends keyof ShopSettingsData>(key: K, value: boolean) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  /** Parse delivery fee input: empty string→null, otherwise number */
  function parsedDeliveryFee(): number | null {
    if (deliveryFeeInput.trim() === "") return null;
    const n = parseFloat(deliveryFeeInput);
    return isNaN(n) ? null : n;
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setMsg(null);

    const payload = {
      ...form,
      default_delivery_fee: parsedDeliveryFee(),
    };

    try {
      const res = await adminFetch("/api/admin/settings/shop", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Save failed.");
      const s: ShopSettingsData = { ...EMPTY, ...json.settings };
      setForm(s);
      setDeliveryFeeInput(s.default_delivery_fee === null ? "" : String(s.default_delivery_fee));
      setMsg({ text: "Shop settings saved successfully.", type: "success" });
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
      {/* ── Identity ─────────────────────────────────────────── */}
      <section className="space-y-4">
        <h3 className="text-sm font-semibold text-slate-700 uppercase tracking-wide">Shop Identity</h3>

        <div>
          <label htmlFor="shop_name" className="block text-sm font-medium text-slate-700 mb-1">
            Shop / Pharmacy Name <span className="text-red-500">*</span>
          </label>
          <input
            id="shop_name"
            type="text"
            value={form.shop_name}
            onChange={(e) => setStr("shop_name", e.target.value)}
            placeholder="Laxmi Narayan Ayurveda Pharma"
            className="block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
          />
          <p className="mt-1 text-xs text-slate-400">
            Shown in: Shop Hero Banner, Order Receipts & Order Emails
          </p>
        </div>
      </section>

      {/* ── Shop Status ──────────────────────────────────────── */}
      <section className="space-y-4">
        <h3 className="text-sm font-semibold text-slate-700 uppercase tracking-wide">Shop Status</h3>
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs text-slate-500 space-y-1">
          <p><strong>Shop Banner mode:</strong> Shows a notice banner on the shop page while orders remain available.</p>
          <p><strong>Pause Orders mode:</strong> Shows a closed message and disables Add to Cart & Place Order buttons.</p>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setBool("shop_notice_enabled", !form.shop_notice_enabled)}
            className={`relative inline-flex h-6 w-11 flex-shrink-0 rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-primary focus:ring-offset-2 ${
              form.shop_notice_enabled ? "bg-amber-400" : "bg-slate-200"
            }`}
            role="switch"
            aria-checked={form.shop_notice_enabled}
          >
            <span
              className={`inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                form.shop_notice_enabled ? "translate-x-5" : "translate-x-0"
              }`}
            />
          </button>
          <span className="text-sm font-medium text-slate-700">
            Show Shop Banner{" "}
            {form.shop_notice_enabled && (
              <span className="text-xs text-amber-600 font-normal">(notice visible)</span>
            )}
          </span>
        </div>

        <div>
          <label htmlFor="shop_notice_message" className="block text-sm font-medium text-slate-700 mb-1">
            Shop Notice Message
          </label>
          <textarea
            id="shop_notice_message"
            value={form.shop_notice_message}
            onChange={(e) => setStr("shop_notice_message", e.target.value)}
            rows={2}
            placeholder="e.g. We are restocking. Orders may be delayed."
            className="block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
          />
          <p className="mt-1 text-xs text-slate-400">
            Shown in: Shop Banner when &quot;Show Shop Banner&quot; is enabled
          </p>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setBool("shop_orders_paused", !form.shop_orders_paused)}
            className={`relative inline-flex h-6 w-11 flex-shrink-0 rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-red-400 focus:ring-offset-2 ${
              form.shop_orders_paused ? "bg-red-500" : "bg-slate-200"
            }`}
            role="switch"
            aria-checked={form.shop_orders_paused}
          >
            <span
              className={`inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                form.shop_orders_paused ? "translate-x-5" : "translate-x-0"
              }`}
            />
          </button>
          <span className="text-sm font-medium text-slate-700">
            Pause All Orders{" "}
            {form.shop_orders_paused && (
              <span className="text-xs text-red-600 font-normal">(ordering disabled)</span>
            )}
          </span>
        </div>

        {form.shop_orders_paused && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">
            All new orders will be blocked. Customers will see the closed message below.
          </div>
        )}

        <div>
          <label htmlFor="shop_closed_message" className="block text-sm font-medium text-slate-700 mb-1">
            Closed / Paused Message
          </label>
          <textarea
            id="shop_closed_message"
            value={form.shop_closed_message}
            onChange={(e) => setStr("shop_closed_message", e.target.value)}
            rows={2}
            placeholder="Our online shop is temporarily closed. Please check back soon."
            className="block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
          />
          <p className="mt-1 text-xs text-slate-400">
            Shown in: Cart & Shop when &quot;Pause All Orders&quot; is enabled
          </p>
        </div>
      </section>

      {/* ── Delivery ─────────────────────────────────────────── */}
      <section className="space-y-4">
        <h3 className="text-sm font-semibold text-slate-700 uppercase tracking-wide">Delivery</h3>
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs text-slate-500 space-y-1">
          <p><strong>Blank / empty:</strong> Show the custom delivery note to the customer.</p>
          <p><strong>0 (zero):</strong> Display &quot;Free Delivery&quot; in the cart and on receipts.</p>
          <p><strong>Amount (e.g. 150):</strong> Show a fixed Rs. fee and add it to the estimated total.</p>
        </div>

        <div>
          <label htmlFor="default_delivery_fee" className="block text-sm font-medium text-slate-700 mb-1">
            Default Delivery Fee (Rs.)
          </label>
          <input
            id="default_delivery_fee"
            type="number"
            min="0"
            step="0.01"
            value={deliveryFeeInput}
            onChange={(e) => setDeliveryFeeInput(e.target.value)}
            placeholder="Leave blank for custom note"
            className="block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
          />
          <p className="mt-1 text-xs text-slate-400">
            Shown in: Cart delivery summary, Order Receipts & Emails
          </p>
        </div>

        <div>
          <label htmlFor="delivery_fee_note" className="block text-sm font-medium text-slate-700 mb-1">
            Custom Delivery Note
          </label>
          <input
            id="delivery_fee_note"
            type="text"
            value={form.delivery_fee_note}
            onChange={(e) => setStr("delivery_fee_note", e.target.value)}
            placeholder="Admin will verify your order and notify you of the delivery fee."
            className="block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
          />
          <p className="mt-1 text-xs text-slate-400">
            Shown when Delivery Fee is blank — Shown in: Cart delivery row
          </p>
        </div>

        <div>
          <label htmlFor="min_delivery_order_amount" className="block text-sm font-medium text-slate-700 mb-1">
            Minimum Delivery Order Amount (Rs.)
          </label>
          <input
            id="min_delivery_order_amount"
            type="number"
            min="0"
            step="1"
            value={form.min_delivery_order_amount}
            onChange={(e) => setForm((p) => ({ ...p, min_delivery_order_amount: Number(e.target.value) }))}
            placeholder="0 — no minimum"
            className="block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
          />
          <p className="mt-1 text-xs text-slate-400">
            Applies to Home Delivery only — 0 means no minimum. Shown in: Cart when fulfillment is Delivery
          </p>
        </div>
      </section>

      {/* ── Inventory ────────────────────────────────────────── */}
      <section className="space-y-4">
        <h3 className="text-sm font-semibold text-slate-700 uppercase tracking-wide">Inventory</h3>

        <div>
          <label htmlFor="low_stock_threshold" className="block text-sm font-medium text-slate-700 mb-1">
            Low-Stock Threshold (units)
          </label>
          <input
            id="low_stock_threshold"
            type="number"
            min="0"
            step="1"
            value={form.low_stock_threshold}
            onChange={(e) => setForm((p) => ({ ...p, low_stock_threshold: Number(e.target.value) }))}
            placeholder="5"
            className="block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
          />
          <p className="mt-1 text-xs text-slate-400">
            Products at or below this quantity show a &quot;Low Stock&quot; badge — Shown in: Shop product cards,
            Admin analytics
          </p>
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
          {saving ? "Saving…" : "Save Shop Settings"}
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
