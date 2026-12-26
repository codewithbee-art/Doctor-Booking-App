import { describe, it, expect } from "vitest";
import { getSlotTier, nepalTodayStr, NPT_OFFSET_MS } from "@/lib/slotTiming";

/**
 * Build a UTC epoch ms value that corresponds to a given Nepal wall-clock
 * date and time (HH:mm). Inverse of the conversion in getSlotTier.
 */
function nptMs(dateAd: string, hh: number, mm: number): number {
  const [y, mon, d] = dateAd.split("-").map(Number);
  return Date.UTC(y, mon - 1, d, hh, mm) - NPT_OFFSET_MS;
}

const DATE = "2082-04-15"; // arbitrary future AD date in the filesystem
const SLOT = "09:00"; // first regular slot
const DURATION = 30; // minutes

// Pre-compute key ms values for the 09:00–09:30 slot
const slotStart = nptMs(DATE, 9, 0);
const slotEnd = slotStart + DURATION * 60_000;

// ─────────────────────────────────────────────────────────────────────────────
// 1. Normal tier
// ─────────────────────────────────────────────────────────────────────────────
describe("getSlotTier — normal", () => {
  it("1 hour before slot starts", () => {
    expect(getSlotTier(DATE, SLOT, DURATION, slotStart - 60 * 60_000)).toBe("normal");
  });

  it("1 ms before the slot_end − 30 min boundary", () => {
    expect(getSlotTier(DATE, SLOT, DURATION, slotEnd - 30 * 60_000 - 1)).toBe("normal");
  });

  it("exactly at slot start is closing_soon (slot_end − 30 min = slot_start for a 30-min slot)", () => {
    // For a 30-min slot, slot_end − 30 min === slot_start, so slot_start triggers closing_soon.
    // This test lives here as a documentation boundary, asserting the actual correct tier.
    expect(getSlotTier(DATE, SLOT, DURATION, slotStart)).toBe("closing_soon");
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 2. Closing-soon tier
// ─────────────────────────────────────────────────────────────────────────────
describe("getSlotTier — closing_soon", () => {
  it("exactly at slot_end − 30 min", () => {
    expect(getSlotTier(DATE, SLOT, DURATION, slotEnd - 30 * 60_000)).toBe("closing_soon");
  });

  it("11 minutes before slot_end", () => {
    expect(getSlotTier(DATE, SLOT, DURATION, slotEnd - 11 * 60_000)).toBe("closing_soon");
  });

  it("1 ms before the slot_end − 10 min boundary", () => {
    expect(getSlotTier(DATE, SLOT, DURATION, slotEnd - 10 * 60_000 - 1)).toBe("closing_soon");
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 3. Online-only tier
// ─────────────────────────────────────────────────────────────────────────────
describe("getSlotTier — online_only", () => {
  it("exactly at slot_end − 10 min", () => {
    expect(getSlotTier(DATE, SLOT, DURATION, slotEnd - 10 * 60_000)).toBe("online_only");
  });

  it("5 minutes before slot_end", () => {
    expect(getSlotTier(DATE, SLOT, DURATION, slotEnd - 5 * 60_000)).toBe("online_only");
  });

  it("1 ms before slot_end", () => {
    expect(getSlotTier(DATE, SLOT, DURATION, slotEnd - 1)).toBe("online_only");
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 4. Passed tier
// ─────────────────────────────────────────────────────────────────────────────
describe("getSlotTier — passed", () => {
  it("exactly at slot_end", () => {
    expect(getSlotTier(DATE, SLOT, DURATION, slotEnd)).toBe("passed");
  });

  it("1 ms after slot_end", () => {
    expect(getSlotTier(DATE, SLOT, DURATION, slotEnd + 1)).toBe("passed");
  });

  it("1 hour after slot_end", () => {
    expect(getSlotTier(DATE, SLOT, DURATION, slotEnd + 60 * 60_000)).toBe("passed");
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 5. Future dates always normal
// ─────────────────────────────────────────────────────────────────────────────
describe("getSlotTier — future dates", () => {
  it("date in 2099 returns normal regardless of current time", () => {
    expect(getSlotTier("2099-12-31", "09:00", 30, Date.now())).toBe("normal");
  });

  it("tomorrow's first slot is normal", () => {
    // Build a date 24 h from now in Nepal time
    const tomorrowNpt = nepalTodayStr(Date.now() + 24 * 60 * 60_000);
    expect(getSlotTier(tomorrowNpt, "09:00", 30)).toBe("normal");
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 6. HH:mm:ss time format is handled
// ─────────────────────────────────────────────────────────────────────────────
describe("getSlotTier — HH:mm:ss format", () => {
  it("strips seconds and classifies as passed at slot_end", () => {
    expect(getSlotTier(DATE, "09:00:00", DURATION, slotEnd)).toBe("passed");
  });

  it("strips seconds and classifies as online_only 5 min before end", () => {
    expect(getSlotTier(DATE, "09:00:00", DURATION, slotEnd - 5 * 60_000)).toBe("online_only");
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 7. Non-30-min durations (specialist slots, e.g. 45 min)
// ─────────────────────────────────────────────────────────────────────────────
describe("getSlotTier — non-30-min duration (45 min specialist)", () => {
  const start45 = nptMs(DATE, 10, 0);
  const end45 = start45 + 45 * 60_000; // 10:00 – 10:45

  it("closing_soon: 11 min before end", () => {
    expect(getSlotTier(DATE, "10:00", 45, end45 - 11 * 60_000)).toBe("closing_soon");
  });

  it("online_only: 9 min before end", () => {
    expect(getSlotTier(DATE, "10:00", 45, end45 - 9 * 60_000)).toBe("online_only");
  });

  it("passed: exactly at slot_end", () => {
    expect(getSlotTier(DATE, "10:00", 45, end45)).toBe("passed");
  });

  it("normal: 31 min before end", () => {
    expect(getSlotTier(DATE, "10:00", 45, end45 - 31 * 60_000)).toBe("normal");
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 8. Last regular slot: 16:30 (slot_end = 17:00 NPT)
// ─────────────────────────────────────────────────────────────────────────────
describe("getSlotTier — last regular slot 16:30 (end 17:00)", () => {
  const lastStart = nptMs(DATE, 16, 30);
  const lastEnd = lastStart + 30 * 60_000; // 17:00

  it("normal 2 hours before 16:30 starts (i.e. at 14:30 NPT)", () => {
    expect(getSlotTier(DATE, "16:30", 30, nptMs(DATE, 14, 30))).toBe("normal");
  });

  it("closing_soon exactly at 16:30 (slot_end − 30 min)", () => {
    // slot_end is 17:00, so slot_end - 30 min = 16:30 = slot start
    expect(getSlotTier(DATE, "16:30", 30, lastEnd - 30 * 60_000)).toBe("closing_soon");
  });

  it("online_only at 16:50 (slot_end − 10 min)", () => {
    expect(getSlotTier(DATE, "16:30", 30, nptMs(DATE, 16, 50))).toBe("online_only");
  });

  it("passed at 17:00 exactly", () => {
    expect(getSlotTier(DATE, "16:30", 30, lastEnd)).toBe("passed");
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 9. nepalTodayStr — Nepal timezone boundary
// ─────────────────────────────────────────────────────────────────────────────
describe("nepalTodayStr — Nepal timezone boundary", () => {
  it("returns YYYY-MM-DD format", () => {
    expect(nepalTodayStr()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("advances past UTC midnight (UTC 23:30 = NPT 05:15 next day)", () => {
    // 2024-01-01T23:30:00Z + 5:45 = 2024-01-02T05:15:00 NPT → "2024-01-02"
    const utcMs = Date.UTC(2024, 0, 1, 23, 30);
    expect(nepalTodayStr(utcMs)).toBe("2024-01-02");
  });

  it("stays on current day when UTC is early morning (UTC 00:00 = NPT 05:45 same day)", () => {
    // 2024-01-01T00:00:00Z + 5:45 = 2024-01-01T05:45:00 NPT → "2024-01-01"
    const utcMs = Date.UTC(2024, 0, 1, 0, 0);
    expect(nepalTodayStr(utcMs)).toBe("2024-01-01");
  });

  it("stays on Jan 1 when UTC is 18:14 (NPT 23:59 — still same day)", () => {
    // 2024-01-01T18:14:00Z + 5:45 = 2024-01-01T23:59:00 NPT → "2024-01-01"
    const utcMs = Date.UTC(2024, 0, 1, 18, 14);
    expect(nepalTodayStr(utcMs)).toBe("2024-01-01");
  });

  it("advances to Jan 2 when UTC is 18:15 (NPT midnight exactly)", () => {
    // 2024-01-01T18:15:00Z + 5:45 = 2024-01-02T00:00:00 NPT → "2024-01-02"
    const utcMs = Date.UTC(2024, 0, 1, 18, 15);
    expect(nepalTodayStr(utcMs)).toBe("2024-01-02");
  });
});
