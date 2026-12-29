"use client";

import { useState, useEffect } from "react";
import { DEFAULT_SETTINGS, PublicSettings } from "./publicSettings";

/** Fetches /api/public/settings on mount; falls back to CLINIC_INFO defaults. */
export function usePublicSettings(): { settings: PublicSettings; loading: boolean } {
  const [settings, setSettings] = useState<PublicSettings>(DEFAULT_SETTINGS);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch("/api/public/settings")
      .then((r) => r.json())
      .then((data) => {
        if (data?.settings) {
          setSettings({ ...DEFAULT_SETTINGS, ...data.settings });
        }
      })
      .catch(() => {/* keep defaults */})
      .finally(() => setLoading(false));
  }, []);

  return { settings, loading };
}
