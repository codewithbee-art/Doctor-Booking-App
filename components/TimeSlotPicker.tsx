"use client";

import type { SlotTier } from "@/lib/slotTiming";

export interface TimeSlot {
  time: string; // "09:00"
  label: string; // "9:00 AM"
  isBooked: boolean;
  tier?: SlotTier; // computed from Nepal Standard Time; undefined treated as "normal"
}

interface TimeSlotPickerProps {
  slots: TimeSlot[];
  selectedTime: string | null;
  onTimeSelect: (time: string) => void;
  loading?: boolean;
  error?: string | null;
}

/** A slot is unavailable when it is booked OR its Nepal-time window has passed. */
function isUnavailable(slot: TimeSlot): boolean {
  return slot.isBooked || slot.tier === "passed";
}

export default function TimeSlotPicker({
  slots,
  selectedTime,
  onTimeSelect,
  loading = false,
  error = null,
}: TimeSlotPickerProps) {
  // Loading state
  if (loading) {
    return (
      <div className="rounded-xl border border-border bg-bg-light px-6 py-8 text-center">
        <svg className="mx-auto mb-3 h-10 w-10 animate-spin text-primary" fill="none" viewBox="0 0 24 24">
          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
        </svg>
        <p className="font-body text-base text-text-secondary">
          Loading available time slots...
        </p>
      </div>
    );
  }

  // Error state
  if (error) {
    return (
      <div className="rounded-xl border border-danger/40 bg-danger/10 px-6 py-8 text-center">
        <svg className="mx-auto mb-3 h-10 w-10 text-danger" fill="none" stroke="currentColor" strokeWidth={1.5} viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z" />
        </svg>
        <p className="font-body text-base font-semibold text-danger">
          Unable to load time slots
        </p>
        <p className="mt-1 font-body text-sm text-text-secondary">
          {error}
        </p>
      </div>
    );
  }

  // Empty state (no slots available)
  if (slots.length === 0) {
    return (
      <div className="rounded-xl border border-border bg-bg-light px-6 py-8 text-center">
        <svg className="mx-auto mb-3 h-10 w-10 text-border" fill="none" stroke="currentColor" strokeWidth={1.5} viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" d="M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 012.25-2.25h13.5A2.25 2.25 0 0121 7.5v11.25m-18 0A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75m-18 0v-7.5A2.25 2.25 0 015.25 9h13.5A2.25 2.25 0 0121 9v7.5" />
        </svg>
        <p className="font-body text-base text-text-secondary">
          Please select a date to see available time slots.
        </p>
      </div>
    );
  }

  // Available = not booked AND not passed
  const available = slots.filter((s) => !isUnavailable(s));

  if (available.length === 0) {
    return (
      <div className="rounded-xl border border-border bg-bg-light px-6 py-8 text-center">
        <p className="font-body text-base font-semibold text-danger">
          No slots available for this date.
        </p>
        <p className="mt-1 font-body text-sm text-text-secondary">
          Please choose a different date.
        </p>
      </div>
    );
  }

  // Determine the timing tier of the currently selected slot (if any)
  const selectedSlot = slots.find((s) => s.time === selectedTime);
  const selectedTier = selectedSlot?.tier;

  return (
    <div>
      <p className="mb-3 font-body text-sm text-text-secondary">
        {available.length} slot{available.length !== 1 ? "s" : ""} available — select your preferred time:
      </p>
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
        {slots.map((slot) => {
          const unavailable = isUnavailable(slot);
          const isSelected = slot.time === selectedTime;
          return (
            <button
              key={slot.time}
              disabled={unavailable}
              onClick={() => onTimeSelect(slot.time)}
              aria-label={`${slot.label}${unavailable ? ", unavailable" : ""}`}
              aria-pressed={isSelected}
              className={[
                "rounded-lg border px-3 py-2 text-sm font-body font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                unavailable
                  ? "cursor-not-allowed border-border bg-bg-light text-text-secondary line-through"
                  : isSelected
                  ? "border-primary bg-primary text-white shadow-sm"
                  : "border-border bg-white text-text-primary hover:border-primary hover:bg-light-blue hover:text-primary",
              ].join(" ")}
            >
              {slot.label}
            </button>
          );
        })}
      </div>

      {/* Tier-based warning banners — shown below the grid when a slot is selected */}
      {selectedTier === "online_only" && (
        <div className="mt-4 rounded-xl border border-sky-300/70 bg-sky-50 px-4 py-3 flex items-start gap-3">
          <svg className="mt-0.5 h-5 w-5 flex-shrink-0 text-sky-600" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="M11.25 11.25l.041-.02a.75.75 0 011.063.852l-.708 2.836a.75.75 0 001.063.853l.041-.021M21 12a9 9 0 11-18 0 9 9 0 0118 0zm-9-3.75h.008v.008H12V8.25z" />
          </svg>
          <div>
            <p className="font-body text-sm font-semibold text-sky-800">Online or phone consultation only</p>
            <p className="mt-0.5 font-body text-sm text-sky-700">
              This slot closes in less than 10 minutes — there may not be enough time to reach the clinic. If you proceed, your appointment will be conducted online or by phone. To visit in person, please select a later slot.
            </p>
          </div>
        </div>
      )}

      {selectedTier === "closing_soon" && (
        <div className="mt-4 rounded-xl border border-amber-300/70 bg-amber-50 px-4 py-3 flex items-start gap-3">
          <svg className="mt-0.5 h-5 w-5 flex-shrink-0 text-amber-600" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z" />
          </svg>
          <div>
            <p className="font-body text-sm font-semibold text-amber-800">Slot closing soon</p>
            <p className="mt-0.5 font-body text-sm text-amber-700">
              This slot closes in less than 30 minutes. Please ensure you can reach the clinic on time, or choose a later slot.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
