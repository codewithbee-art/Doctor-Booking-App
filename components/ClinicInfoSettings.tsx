"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import Image from "next/image";
import { adminFetch } from "@/lib/adminFetch";

interface ClinicSettings {
  clinic_name: string;
  doctor_name: string;
  specialty: string;
  address: string;
  phone: string;
  whatsapp_number: string;
  email: string;
  hours_days: string;
  hours_time: string;
  emergency_note: string;
  facebook_url: string;
  instagram_url: string;
  linkedin_url: string;
  youtube_url: string;
  tiktok_url: string;
  hero_image_url: string;
  about_image_url: string;
}

const EMPTY: ClinicSettings = {
  clinic_name: "",
  doctor_name: "",
  specialty: "",
  address: "",
  phone: "",
  whatsapp_number: "",
  email: "",
  hours_days: "",
  hours_time: "",
  emergency_note: "",
  facebook_url: "",
  instagram_url: "",
  linkedin_url: "",
  youtube_url: "",
  tiktok_url: "",
  hero_image_url: "",
  about_image_url: "",
};

/** Helper: a labelled input with a helper caption below. */
function Field({
  label,
  hint,
  id,
  value,
  onChange,
  required,
  placeholder,
}: {
  label: string;
  hint: string;
  id: keyof ClinicSettings;
  value: string;
  onChange: (k: keyof ClinicSettings, v: string) => void;
  required?: boolean;
  placeholder?: string;
}) {
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium text-slate-700 mb-1">
        {label} {required && <span className="text-red-500">*</span>}
      </label>
      <input
        id={id}
        type="text"
        value={value}
        onChange={(e) => onChange(id, e.target.value)}
        placeholder={placeholder}
        className="block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
      />
      <p className="mt-1 text-xs text-slate-400">{hint}</p>
    </div>
  );
}

/** Image upload + preview field for hero / about photos. */
function ImageField({
  label,
  hint,
  fieldKey,
  value,
  onUploaded,
  onReset,
}: {
  label: string;
  hint: string;
  fieldKey: keyof ClinicSettings;
  value: string;
  onUploaded: (k: keyof ClinicSettings, url: string) => void;
  onReset: (k: keyof ClinicSettings) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  async function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setUploadError(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await adminFetch("/api/admin/settings/upload-image", { method: "POST", body: fd });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error ?? "Upload failed.");
      onUploaded(fieldKey, json.url as string);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "Upload failed.");
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  return (
    <div className="space-y-2">
      <p className="block text-sm font-medium text-slate-700">{label}</p>
      {value ? (
        <div className="relative inline-block overflow-hidden rounded-lg border border-slate-200 shadow-sm">
          <Image
            src={value}
            alt={label}
            width={160}
            height={120}
            className="h-28 w-40 object-cover"
            unoptimized
          />
        </div>
      ) : (
        <div className="flex h-28 w-40 items-center justify-center rounded-lg border border-dashed border-slate-300 bg-slate-50 text-xs text-slate-400">
          Using default photo
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={uploading}
          onClick={() => inputRef.current?.click()}
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-sm transition-colors hover:bg-slate-50 disabled:opacity-60"
        >
          {uploading ? "Uploading…" : "Upload Image"}
        </button>
        {value && (
          <button
            type="button"
            onClick={() => onReset(fieldKey)}
            className="rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-600 transition-colors hover:bg-red-100"
          >
            Reset to Default
          </button>
        )}
        <input
          ref={inputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="hidden"
          onChange={handleFile}
        />
      </div>
      {uploadError && <p className="text-xs text-red-600">{uploadError}</p>}
      <p className="text-xs text-slate-400">{hint}</p>
    </div>
  );
}

export default function ClinicInfoSettings() {
  const [form, setForm] = useState<ClinicSettings>(EMPTY);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ text: string; type: "success" | "error" } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminFetch("/api/admin/settings/clinic");
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Failed to load.");
      setForm({ ...EMPTY, ...json.settings });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load clinic settings.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  function set(key: keyof ClinicSettings, value: string) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  function setImage(key: keyof ClinicSettings, url: string) {
    setForm((prev) => ({ ...prev, [key]: url }));
  }

  function resetImage(key: keyof ClinicSettings) {
    setForm((prev) => ({ ...prev, [key]: "" }));
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setMsg(null);
    try {
      const res = await adminFetch("/api/admin/settings/clinic", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Save failed.");
      setForm({ ...EMPTY, ...json.settings });
      setMsg({ text: "Clinic info saved successfully.", type: "success" });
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
        <h3 className="text-sm font-semibold text-slate-700 uppercase tracking-wide">Identity</h3>

        <Field
          label="Clinic / Practice Name" id="clinic_name" required
          value={form.clinic_name} onChange={set}
          placeholder="Dr. Bishnu Acharya Medical Practice"
          hint="Shown in: Navbar, Homepage, Footer, Receipts & Emails"
        />
        <Field
          label="Doctor / Physician Name" id="doctor_name" required
          value={form.doctor_name} onChange={set}
          placeholder="Dr. Bishnu Acharya"
          hint="Shown in: Navbar brand, Homepage hero, Booking confirmation emails"
        />
        <Field
          label="Specialty" id="specialty"
          value={form.specialty} onChange={set}
          placeholder="Ayurvedic General Physician & Family Care"
          hint="Shown in: Homepage hero subtitle, About page"
        />
      </section>

      {/* ── Contact ──────────────────────────────────────────── */}
      <section className="space-y-4">
        <h3 className="text-sm font-semibold text-slate-700 uppercase tracking-wide">Contact</h3>

        <Field
          label="Address" id="address" required
          value={form.address} onChange={set}
          placeholder="New Baneshwor, Kathmandu"
          hint="Shown in: Footer, Receipts & Emails"
        />
        <Field
          label="Phone Number" id="phone" required
          value={form.phone} onChange={set}
          placeholder="+977-9868617515"
          hint="Shown in: Homepage CTA, Booking page, Footer, Receipts & Emails (include country code)"
        />
        <Field
          label="WhatsApp Number (digits only)" id="whatsapp_number"
          value={form.whatsapp_number} onChange={set}
          placeholder="9779868617515"
          hint="Shown in: Floating WhatsApp button, Footer — enter digits only, e.g. 9779868617515"
        />
        <Field
          label="Email Address" id="email" required
          value={form.email} onChange={set}
          placeholder="dr.bishnuacharya.np@gmail.com"
          hint="Shown in: Footer, Contact section, Receipts & Emails"
        />
      </section>

      {/* ── Hours ────────────────────────────────────────────── */}
      <section className="space-y-4">
        <h3 className="text-sm font-semibold text-slate-700 uppercase tracking-wide">Operating Hours</h3>

        <Field
          label="Operating Days" id="hours_days" required
          value={form.hours_days} onChange={set}
          placeholder="Sunday – Saturday"
          hint="Shown in: Homepage CTA banner, Footer, Chatbot responses"
        />
        <Field
          label="Operating Times" id="hours_time" required
          value={form.hours_time} onChange={set}
          placeholder="9:00 AM – 5:00 PM"
          hint="Shown in: Homepage CTA banner, Footer, Chatbot responses"
        />
        <Field
          label="Emergency Note" id="emergency_note"
          value={form.emergency_note} onChange={set}
          placeholder="24/7 Emergency Available"
          hint="Shown in: Footer — leave blank to hide"
        />
      </section>

      {/* ── Social Links ─────────────────────────────────────── */}
      <section className="space-y-4">
        <h3 className="text-sm font-semibold text-slate-700 uppercase tracking-wide">Social Links</h3>
        <p className="text-xs text-slate-400 -mt-2">Leave a field blank to hide the icon in the Footer.</p>

        <Field
          label="Facebook URL" id="facebook_url"
          value={form.facebook_url} onChange={set}
          placeholder="https://facebook.com/yourpage"
          hint="Shown in: Footer — blank to hide"
        />
        <Field
          label="Instagram URL" id="instagram_url"
          value={form.instagram_url} onChange={set}
          placeholder="https://instagram.com/yourhandle"
          hint="Shown in: Footer — blank to hide"
        />
        <Field
          label="LinkedIn URL" id="linkedin_url"
          value={form.linkedin_url} onChange={set}
          placeholder="https://linkedin.com/in/yourprofile"
          hint="Shown in: Footer — blank to hide"
        />
        <Field
          label="YouTube URL" id="youtube_url"
          value={form.youtube_url} onChange={set}
          placeholder="https://youtube.com/@yourchannel"
          hint="Shown in: Footer — blank to hide"
        />
        <Field
          label="TikTok URL" id="tiktok_url"
          value={form.tiktok_url} onChange={set}
          placeholder="https://tiktok.com/@yourhandle"
          hint="Shown in: Footer — blank to hide"
        />
      </section>

      {/* ── Homepage Photos ──────────────────────────────────── */}
      <section className="space-y-5">
        <div>
          <h3 className="text-sm font-semibold text-slate-700 uppercase tracking-wide">Homepage Photos</h3>
          <p className="mt-1 text-xs text-slate-400">
            Upload an image to override the default photo. Click <strong>Reset to Default</strong> to go back to the built-in image.
            After uploading, click <strong>Save Clinic Info</strong> to persist the new URL.
          </p>
        </div>

        <ImageField
          label="Hero Doctor Photo"
          hint="Shown in: Homepage Hero section (right side)"
          fieldKey="hero_image_url"
          value={form.hero_image_url}
          onUploaded={setImage}
          onReset={resetImage}
        />
        <ImageField
          label="About Section Photo"
          hint="Shown in: Homepage About / Doctor Profile section"
          fieldKey="about_image_url"
          value={form.about_image_url}
          onUploaded={setImage}
          onReset={resetImage}
        />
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
          {saving ? "Saving…" : "Save Clinic Info"}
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
