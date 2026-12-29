"use client";

import { useState, useEffect, useRef, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import BSADCalendar, { CalendarMode } from "@/components/BSADCalendar";
import TimeSlotPicker, { TimeSlot } from "@/components/TimeSlotPicker";
import BookingForm, { BookingFormData } from "@/components/BookingForm";
import { formatBS } from "@/lib/dateConvert";
import { getSlotTier } from "@/lib/slotTiming";
import { usePublicSettings } from "@/lib/usePublicSettings";
import { deriveHrefs } from "@/lib/publicSettings";

type Step = "pick" | "details" | "success";

/** Raw slot data stored from the API; used to recompute tiers client-side. */
interface RawApiSlot {
  slot_date_ad: string;
  slot_time: string;
  is_booked: boolean;
}

/** Convert raw API slots to TimeSlot[] using the current Nepal time. */
function computeSlots(rawSlots: RawApiSlot[]): TimeSlot[] {
  return rawSlots.map((slot) => {
    const [hour, minute] = slot.slot_time.split(":").map(Number);
    const suffix = hour >= 12 ? "PM" : "AM";
    const displayHour = hour % 12 || 12;
    const label = `${displayHour}:${String(minute).padStart(2, "0")} ${suffix}`;
    return {
      time: slot.slot_time,
      label,
      isBooked: slot.is_booked,
      tier: getSlotTier(slot.slot_date_ad, slot.slot_time, 30),
    };
  });
}

function formatDisplayDate(dateStr: string) {
  return new Date(dateStr + "T00:00:00").toLocaleDateString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

function formatDisplayTime(timeStr: string) {
  const [h, m] = timeStr.split(":").map(Number);
  const suffix = h >= 12 ? "PM" : "AM";
  const hour = h % 12 || 12;
  return `${hour}:${String(m).padStart(2, "0")} ${suffix}`;
}

function BookingPageInner() {
  const searchParams = useSearchParams();
  const isCounselling = searchParams.get("type") === "counselling";
  const { settings } = usePublicSettings();
  const { phoneHref } = deriveHrefs(settings);

  const [step, setStep] = useState<Step>("pick");
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [selectedTime, setSelectedTime] = useState<string | null>(null);
  const [calendarMode, setCalendarMode] = useState<CalendarMode>("BS");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [confirmedName, setConfirmedName] = useState("");
  const [receiptToken, setReceiptToken] = useState<string | null>(null);
  const [counsellingDetails, setCounsellingDetails] = useState<{ consultation_mode?: string; payment_preference?: string } | null>(null);
  const [submittedAsCounselling, setSubmittedAsCounselling] = useState(false);

  // Slots API state
  const [slots, setSlots] = useState<TimeSlot[]>([]);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [slotsError, setSlotsError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  // Raw API data ref for client-side tier recomputation (avoids stale closures)
  const rawSlotsRef = useRef<RawApiSlot[]>([]);
  const selectedTimeRef = useRef<string | null>(null);

  // Keep selectedTimeRef in sync with state
  useEffect(() => {
    selectedTimeRef.current = selectedTime;
  }, [selectedTime]);

  // Live tier refresh every 30 s while the booking form is open
  useEffect(() => {
    if (step === "success") return;

    const timer = setInterval(() => {
      if (rawSlotsRef.current.length === 0) return;
      const updated = computeSlots(rawSlotsRef.current);
      setSlots(updated);

      // If the selected slot just crossed into "passed", clear the selection
      const sel = selectedTimeRef.current;
      if (sel) {
        const selSlot = updated.find((s) => s.time === sel);
        if (selSlot?.tier === "passed") {
          setSelectedTime(null);
        }
      }
    }, 30_000);

    return () => clearInterval(timer);
  }, [step]);

  // Fetch slots from API when date is selected
  useEffect(() => {
    if (!selectedDate) {
      rawSlotsRef.current = [];
      setSlots([]);
      setSlotsError(null);
      return;
    }

    async function fetchSlots() {
      setSlotsLoading(true);
      setSlotsError(null);
      setSelectedTime(null);

      try {
        const response = await fetch(`/api/slots?date=${encodeURIComponent(selectedDate!)}`);
        const data = await response.json();

        if (!response.ok) {
          throw new Error(data.error || "Failed to fetch slots");
        }

        if (data.success && Array.isArray(data.slots)) {
          // Store raw data for live tier recomputation
          rawSlotsRef.current = data.slots.map((slot: { slot_date_ad: string; slot_time: string; is_booked: boolean }) => ({
            slot_date_ad: slot.slot_date_ad,
            slot_time: slot.slot_time,
            is_booked: slot.is_booked,
          }));
          setSlots(computeSlots(rawSlotsRef.current));
        } else {
          throw new Error("Invalid response format");
        }
      } catch (err) {
        console.error("Failed to fetch slots:", err);
        setSlotsError(err instanceof Error ? err.message : "An unexpected error occurred");
        rawSlotsRef.current = [];
        setSlots([]);
      } finally {
        setSlotsLoading(false);
      }
    }

    fetchSlots();
  }, [selectedDate]);

  function handleDateSelect(date: string) {
    setSelectedDate(date);
  }

  function handleContinue() {
    if (selectedDate && selectedTime) {
      setStep("details");
    }
  }

  function handleBack() {
    setStep("pick");
  }

  async function handleSubmit(data: BookingFormData) {
    if (!selectedDate || !selectedTime) return;

    // Guard: reject immediately if the slot has passed since step 1
    const currentTier = getSlotTier(selectedDate, selectedTime, 30);
    if (currentTier === "passed") {
      setSubmitError("Your selected time slot has already passed. Please go back and choose a new slot.");
      return;
    }

    setIsSubmitting(true);
    setSubmitError(null);

    try {
      const payload: Record<string, unknown> = {
        patient_name: data.fullName,
        patient_phone: data.phone,
        patient_email: data.email || undefined,
        problem: data.problem,
        appointment_date_ad: selectedDate,
        appointment_date_bs: formatBS(selectedDate),
        appointment_time: selectedTime,
      };

      const isCounsellingSubmission = !!data.isCounsellingBooking;
      if (isCounsellingSubmission) {
        payload.booking_type = "counselling";
        payload.consultation_mode = data.consultation_mode;
        payload.privacy_preference = data.privacy_preference;
        payload.payment_preference = data.payment_preference;
        payload.counselling_reason = data.counselling_reason || undefined;
      }

      const response = await fetch("/api/bookings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || "Failed to create booking");
      }

      if (result.success && result.receipt_token) {
        setConfirmedName(data.fullName);
        setReceiptToken(result.receipt_token);
        setSubmittedAsCounselling(isCounsellingSubmission);
        if (isCounsellingSubmission) {
          setCounsellingDetails({
            consultation_mode: data.consultation_mode,
            payment_preference: data.payment_preference,
          });
        }
        setStep("success");
        // Refresh slots so the booked slot appears unavailable
        await refreshSlots();
      } else {
        throw new Error("Unexpected response from server");
      }
    } catch (err) {
      console.error("Booking submission failed:", err);
      setSubmitError(err instanceof Error ? err.message : "An unexpected error occurred");
    } finally {
      setIsSubmitting(false);
    }
  }

  // Refresh slots for the currently selected date
  async function refreshSlots() {
    if (!selectedDate) return;

    try {
      const response = await fetch(`/api/slots?date=${encodeURIComponent(selectedDate)}`);
      const data = await response.json();

      if (response.ok && data.success && Array.isArray(data.slots)) {
        rawSlotsRef.current = data.slots.map((slot: { slot_date_ad: string; slot_time: string; is_booked: boolean }) => ({
          slot_date_ad: slot.slot_date_ad,
          slot_time: slot.slot_time,
          is_booked: slot.is_booked,
        }));
        setSlots(computeSlots(rawSlotsRef.current));
      }
    } catch (err) {
      console.error("Failed to refresh slots:", err);
    }
  }

  function handleBookAnother() {
    setStep("pick");
    setSelectedDate(null);
    setSelectedTime(null);
    setConfirmedName("");
    setReceiptToken(null);
    setCalendarMode("BS");
    rawSlotsRef.current = [];
    setSlots([]);
    setSlotsError(null);
    setSubmitError(null);
  }

  const stepNumber = step === "pick" ? 1 : step === "details" ? 2 : 3;

  // Current timing tier of the selected slot (for step-2 warnings and button guard)
  const selectedSlotTier = slots.find((s) => s.time === selectedTime)?.tier;

  return (
    <main className="min-h-screen bg-bg-light">
      {/* Page Header */}

      <div className="bg-primary px-4 py-12 md:py-16 text-center">
        <h1 className="font-heading text-3xl font-bold text-white md:text-4xl">
          {isCounselling ? "Book Private Counselling" : "Book an Appointment"}
        </h1>
        <p className="mt-3 font-body text-lg text-light-blue/90 max-w-xl mx-auto">
          {isCounselling
            ? "Choose a convenient date and time for your confidential consultation. Your privacy is our priority."
            : "Choose a convenient date and time, then fill in your details. We will confirm your appointment promptly."}
        </p>
        {isCounselling && (
          <div className="mt-4 inline-flex items-center gap-2 rounded-full bg-white/10 px-4 py-1.5 font-body text-sm text-white/90">
            <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 10.5V6.75a4.5 4.5 0 10-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 002.25-2.25v-6.75a2.25 2.25 0 00-2.25-2.25H6.75a2.25 2.25 0 00-2.25 2.25v6.75a2.25 2.25 0 002.25 2.25z" />
            </svg>
            Private &amp; Confidential
          </div>
        )}
      </div>

      <div className="mx-auto max-w-3xl px-4 py-10 md:py-14">
        {/* Success screen */}
        {step === "success" && (
          <div className="rounded-2xl border border-accent/30 bg-white px-6 py-12 text-center shadow-sm md:px-12">
            <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-full bg-accent/10">
              <svg className="h-9 w-9 text-accent" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
            </div>
            <h2 className="font-heading text-2xl font-bold text-text-primary md:text-3xl">
              {submittedAsCounselling ? "Private Counselling Booking Received!" : "Booking Received!"}
            </h2>
            <p className="mt-3 font-body text-lg text-text-secondary">
              Thank you, <span className="font-semibold text-text-primary">{confirmedName}</span>. Your {submittedAsCounselling ? "private counselling" : "appointment"} request has been submitted.
            </p>
            {selectedDate && selectedTime && (
              <div className="mt-5 inline-block rounded-xl border border-light-blue bg-light-blue/30 px-6 py-4 text-left">
                <p className="font-body text-sm font-semibold text-primary mb-2">
                  {submittedAsCounselling ? "Private Counselling Details" : "Appointment Details"}
                </p>
                {submittedAsCounselling && (
                  <p className="font-body text-sm text-text-primary mb-1">
                    <span className="font-semibold">Type:</span>{" "}
                    <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary">
                      Private Counselling
                    </span>
                  </p>
                )}
                <p className="font-body text-base text-text-primary">
                  <span className="font-semibold">Date (BS):</span> {formatBS(selectedDate)}
                </p>
                <p className="font-body text-sm text-text-secondary mt-0.5">
                  <span className="font-semibold">Date (AD):</span> {formatDisplayDate(selectedDate)}
                </p>
                <p className="font-body text-base text-text-primary mt-1">
                  <span className="font-semibold">Time:</span> {formatDisplayTime(selectedTime)}
                </p>
                {submittedAsCounselling && counsellingDetails && (
                  <>
                    <p className="font-body text-sm text-text-primary mt-1">
                      <span className="font-semibold">Mode:</span>{" "}
                      {counsellingDetails.consultation_mode === "phone" ? "Phone Call" : counsellingDetails.consultation_mode === "video" ? "Video Call" : "In-Person"}
                    </p>
                    <p className="font-body text-sm text-text-primary mt-0.5">
                      <span className="font-semibold">Payment:</span>{" "}
                      {counsellingDetails.payment_preference === "pay_later" ? "Pay Later" : counsellingDetails.payment_preference === "pay_on_visit" ? "Pay on Visit" : "Pay Now"}
                    </p>
                  </>
                )}
              </div>
            )}
            <p className="mt-5 font-body text-base text-text-secondary">
              {submittedAsCounselling && counsellingDetails?.payment_preference === "pay_later"
                ? "Our team will contact you to confirm your appointment and discuss payment."
                : submittedAsCounselling && counsellingDetails?.payment_preference === "pay_on_visit"
                ? "Please visit the clinic at your scheduled time. Payment will be collected during your visit."
                : submittedAsCounselling && counsellingDetails?.payment_preference === "pay_now"
                ? "Our team will contact you to arrange payment and confirm your appointment."
                : "We will call you to confirm. If you do not hear from us within 24 hours, please call us directly."}
            </p>
            <div className="mt-8 flex flex-col items-center gap-3 sm:flex-row sm:justify-center">
              {receiptToken && (
                <a
                  href={`/receipt?type=booking&token=${receiptToken}`}
                  className="flex items-center gap-2 rounded-lg bg-primary px-6 py-3 font-body text-base font-semibold text-white hover:bg-primary/90 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M6.72 13.829c-.24.03-.48.062-.72.096m.72-.096a42.415 42.415 0 0110.56 0m-10.56 0L6.34 18m10.94-4.171c.24.03.48.062.72.096m-.72-.096L17.66 18m0 0l.229 2.523a1.125 1.125 0 01-1.12 1.227H7.231c-.662 0-1.18-.568-1.12-1.227L6.34 18m11.318 0h1.091A2.25 2.25 0 0021 15.75V9.456c0-1.081-.768-2.015-1.837-2.175a48.055 48.055 0 00-1.913-.247M6.34 18H5.25A2.25 2.25 0 013 15.75V9.456c0-1.081.768-2.015 1.837-2.175a48.041 48.041 0 011.913-.247m10.5 0a48.536 48.536 0 00-10.5 0m10.5 0V3.375c0-.621-.504-1.125-1.125-1.125h-8.25c-.621 0-1.125.504-1.125 1.125v3.659M18 10.5h.008v.008H18V10.5zm-3 0h.008v.008H15V10.5z" />
                  </svg>
                  View Receipt
                </a>
              )}
              <a
                href={phoneHref}
                className="flex items-center gap-2 rounded-lg border border-border bg-white px-6 py-3 font-body text-base font-semibold text-text-primary hover:bg-bg-light transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <svg className="h-4 w-4 text-primary" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 6.75c0 8.284 6.716 15 15 15h2.25a2.25 2.25 0 002.25-2.25v-1.372c0-.516-.351-.966-.852-1.091l-4.423-1.106c-.44-.11-.902.055-1.173.417l-.97 1.293c-.282.376-.769.542-1.21.38a12.035 12.035 0 01-7.143-7.143c-.162-.441.004-.928.38-1.21l1.293-.97c.363-.271.527-.734.417-1.173L6.963 3.102a1.125 1.125 0 00-1.091-.852H4.5A2.25 2.25 0 002.25 4.5v2.25z" />
                </svg>
                Call the Clinic
              </a>
              <button
                onClick={handleBookAnother}
                className="rounded-lg bg-accent px-6 py-3 font-body text-base font-semibold text-white shadow-sm hover:bg-accent-hover transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                Book Another Appointment
              </button>
            </div>
          </div>
        )}

        {/* Step 1 & 2 */}
        {step !== "success" && (
          <>
            {/* Progress indicator */}
            <div className="mb-8 flex items-center justify-center gap-3">
              {[
                { n: 1, label: "Choose Date & Time" },
                { n: 2, label: "Your Details" },
              ].map(({ n, label }, idx) => (
                <div key={n} className="flex items-center gap-3">
                  <div className="flex items-center gap-2">
                    <div
                      className={[
                        "flex h-8 w-8 items-center justify-center rounded-full text-sm font-semibold font-body transition-colors",
                        stepNumber >= n
                          ? "bg-primary text-white"
                          : "border-2 border-border bg-white text-text-secondary",
                      ].join(" ")}
                      aria-current={stepNumber === n ? "step" : undefined}
                    >
                      {stepNumber > n ? (
                        <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={3} viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
                        </svg>
                      ) : (
                        n
                      )}
                    </div>
                    <span
                      className={[
                        "hidden font-body text-sm font-medium sm:block",
                        stepNumber >= n ? "text-primary" : "text-text-secondary",
                      ].join(" ")}
                    >
                      {label}
                    </span>
                  </div>
                  {idx === 0 && (
                    <div className={["h-px w-8 sm:w-12", stepNumber > 1 ? "bg-primary" : "bg-border"].join(" ")} />
                  )}
                </div>
              ))}
            </div>

            <div className="rounded-2xl border border-border bg-white shadow-sm">
              <div className="border-b border-border px-6 py-5">
                <h2 className="font-heading text-xl font-bold text-text-primary">
                  {step === "pick" ? "Step 1: Choose Date & Time" : "Step 2: Your Details"}
                </h2>
                <p className="mt-1 font-body text-sm text-text-secondary">
                  {step === "pick"
                    ? "Select a date from the calendar, then pick an available time slot."
                    : "Please fill in your details so we can confirm your appointment."}
                </p>
              </div>

              <div className="px-6 py-6">
                {step === "pick" && (
                  <div className="space-y-6">
                    <div>
                      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                        <h3 className="font-body text-base font-semibold text-text-primary">
                          Select Date
                        </h3>
                        {/* BS / AD toggle */}
                        <div
                          role="group"
                          aria-label="Calendar mode"
                          className="flex rounded-lg border border-border overflow-hidden"
                        >
                          {(["BS", "AD"] as CalendarMode[]).map((mode) => (
                            <button
                              key={mode}
                              type="button"
                              onClick={() => setCalendarMode(mode)}
                              aria-pressed={calendarMode === mode}
                              className={[
                                "px-4 py-1.5 font-body text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary",
                                calendarMode === mode
                                  ? "bg-primary text-white"
                                  : "bg-white text-text-secondary hover:bg-bg-light hover:text-primary",
                              ].join(" ")}
                            >
                              {mode}
                            </button>
                          ))}
                        </div>
                      </div>
                      <BSADCalendar
                        selectedDate={selectedDate}
                        onDateSelect={handleDateSelect}
                        calendarMode={calendarMode}
                      />
                    </div>

                    <div>
                      <h3 className="mb-3 font-body text-base font-semibold text-text-primary">
                        Select Time
                      </h3>
                      <TimeSlotPicker
                        slots={slots}
                        selectedTime={selectedTime}
                        onTimeSelect={setSelectedTime}
                        loading={slotsLoading}
                        error={slotsError}
                      />
                    </div>

                    <div className="flex justify-end pt-2">
                      <button
                        onClick={handleContinue}
                        disabled={!selectedDate || !selectedTime || selectedSlotTier === "passed"}
                        className="flex items-center gap-2 rounded-lg bg-accent px-8 py-3 font-body text-base font-semibold text-white shadow-sm transition-colors hover:bg-accent-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        Continue
                        <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" />
                        </svg>
                      </button>
                    </div>
                  </div>
                )}

                {step === "details" && selectedDate && selectedTime && (
                  <>
                    {/* Tier-based warning on the details step */}
                    {selectedSlotTier === "passed" && (
                      <div className="mb-6 rounded-xl border border-danger/40 bg-danger/10 px-5 py-4 flex items-start gap-3">
                        <svg className="mt-0.5 h-5 w-5 flex-shrink-0 text-danger" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z" />
                        </svg>
                        <div>
                          <p className="font-body text-sm font-semibold text-danger">Time slot has passed</p>
                          <p className="font-body text-sm text-text-secondary">Your selected slot is no longer available. Please go back and choose a new time.</p>
                        </div>
                      </div>
                    )}

                    {selectedSlotTier === "online_only" && (
                      <div className="mb-6 rounded-xl border border-sky-300/70 bg-sky-50 px-5 py-4 flex items-start gap-3">
                        <svg className="mt-0.5 h-5 w-5 flex-shrink-0 text-sky-600" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M11.25 11.25l.041-.02a.75.75 0 011.063.852l-.708 2.836a.75.75 0 001.063.853l.041-.021M21 12a9 9 0 11-18 0 9 9 0 0118 0zm-9-3.75h.008v.008H12V8.25z" />
                        </svg>
                        <div>
                          <p className="font-body text-sm font-semibold text-sky-800">Online or phone consultation only</p>
                          <p className="font-body text-sm text-sky-700">This slot closes in less than 10 minutes. Your appointment will be conducted online or by phone.</p>
                        </div>
                      </div>
                    )}

                    {selectedSlotTier === "closing_soon" && (
                      <div className="mb-6 rounded-xl border border-amber-300/70 bg-amber-50 px-5 py-4 flex items-start gap-3">
                        <svg className="mt-0.5 h-5 w-5 flex-shrink-0 text-amber-600" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z" />
                        </svg>
                        <div>
                          <p className="font-body text-sm font-semibold text-amber-800">Slot closing soon</p>
                          <p className="font-body text-sm text-amber-700">This slot closes in less than 30 minutes. Please ensure you can reach the clinic on time.</p>
                        </div>
                      </div>
                    )}

                    {submitError && (
                      <div className="mb-6 rounded-xl border border-danger/40 bg-danger/10 px-5 py-4 flex items-start gap-3">
                        <svg className="mt-0.5 h-5 w-5 flex-shrink-0 text-danger" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z" />
                        </svg>
                        <div>
                          <p className="font-body text-sm font-semibold text-danger">Booking failed</p>
                          <p className="font-body text-sm text-text-secondary">{submitError}</p>
                        </div>
                      </div>
                    )}
                    <BookingForm
                      selectedDate={selectedDate}
                      selectedTime={selectedTime}
                      onBack={handleBack}
                      onSubmit={handleSubmit}
                      isSubmitting={isSubmitting}
                      isCounselling={isCounselling}
                    />
                  </>
                )}
              </div>
            </div>

            {/* Help note */}
            <div className="mt-6 rounded-xl border border-border bg-white px-5 py-4 flex items-start gap-3">
              <svg className="mt-0.5 h-5 w-5 flex-shrink-0 text-primary" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M11.25 11.25l.041-.02a.75.75 0 011.063.852l-.708 2.836a.75.75 0 001.063.853l.041-.021M21 12a9 9 0 11-18 0 9 9 0 0118 0zm-9-3.75h.008v.008H12V8.25z" />
              </svg>
              <p className="font-body text-sm text-text-secondary leading-relaxed">
                Need help? Call us at{" "}
                <a href={phoneHref} className="font-semibold text-primary underline underline-offset-2 hover:text-primary-dark">
                  {settings.phone}
                </a>{" "}
                and we will book your appointment over the phone.
              </p>
            </div>
          </>
        )}
      </div>
    </main>
  );
}

export default function BookingPage() {
  return (
    <Suspense fallback={
      <main className="min-h-screen bg-bg-light">
        <div className="bg-primary px-4 py-12 md:py-16 text-center">
          <h1 className="font-heading text-3xl font-bold text-white md:text-4xl">Book an Appointment</h1>
          <p className="mt-3 font-body text-lg text-light-blue/90">Loading...</p>
        </div>
      </main>
    }>
      <BookingPageInner />
    </Suspense>
  );
}
