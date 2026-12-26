/**
 * Shared slot-timing helper for Nepal Standard Time (NPT = UTC+5:45, no DST).
 * Used by both client components and API route handlers — no server-only imports.
 */

/** Nepal Standard Time offset in milliseconds (UTC+5:45). */
export const NPT_OFFSET_MS = (5 * 60 + 45) * 60 * 1000; // 20_700_000 ms

/**
 * Four timing tiers for a booking slot, computed relative to NPT.
 *
 *   normal       — slot ends more than 30 minutes from now (or any future date)
 *   closing_soon — slot ends in 10–30 minutes
 *   online_only  — slot ends in < 10 minutes (last-minute, remote only)
 *   passed       — slot has already ended
 */
export type SlotTier = "normal" | "closing_soon" | "online_only" | "passed";

/**
 * Today's date string in Nepal Standard Time, formatted as "YYYY-MM-DD".
 * @param nowMs - override epoch ms (useful in tests); defaults to Date.now()
 */
export function nepalTodayStr(nowMs?: number): string {
  const ms = (nowMs ?? Date.now()) + NPT_OFFSET_MS;
  return new Date(ms).toISOString().slice(0, 10);
}

/**
 * Classify a slot into one of four timing tiers based on Nepal Standard Time.
 *
 * Tier boundaries (all evaluated in NPT wall-clock, == lands in the later tier):
 *   passed       — now >= slot_end
 *   online_only  — slot_end - 10 min <= now < slot_end
 *   closing_soon — slot_end - 30 min <= now < slot_end - 10 min
 *   normal       — now < slot_end - 30 min
 *
 * @param dateAd      "YYYY-MM-DD" appointment date in AD (Gregorian)
 * @param slotTime    "HH:mm" or "HH:mm:ss" Nepal wall-clock time
 * @param durationMin slot length in minutes (30 for regular slots)
 * @param nowMs       override epoch ms for testing; defaults to Date.now()
 */
export function getSlotTier(
  dateAd: string,
  slotTime: string,
  durationMin: number,
  nowMs?: number
): SlotTier {
  const now = nowMs ?? Date.now();

  const [year, mon, day] = dateAd.split("-").map(Number);
  const [hStr, mStr] = slotTime.split(":");
  const hour = Number(hStr);
  const min = Number(mStr);

  // Convert Nepal wall-clock time to UTC epoch.
  // Nepal is UTC+5:45, so Nepal HH:mm on date = Date.UTC(y,m,d,HH,mm) − NPT_OFFSET_MS.
  const slotStartMs = Date.UTC(year, mon - 1, day, hour, min) - NPT_OFFSET_MS;
  const slotEndMs = slotStartMs + durationMin * 60_000;

  if (now >= slotEndMs) return "passed";
  if (now >= slotEndMs - 10 * 60_000) return "online_only";
  if (now >= slotEndMs - 30 * 60_000) return "closing_soon";
  return "normal";
}
