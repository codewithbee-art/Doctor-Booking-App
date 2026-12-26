"use client";

import { Suspense, useEffect, useState, useCallback, useMemo } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useStaffProfile } from "@/lib/useStaffProfile";
import AdminAccessDenied from "@/components/AdminAccessDenied";
import AdminInactive from "@/components/AdminInactive";
import AdminPageHeader from "@/components/AdminPageHeader";
import { formatBS } from "@/lib/dateConvert";
import { adminFetch } from "@/lib/adminFetch";

/* ------------------------------------------------------------------ */
/*  Types                                                              */
/* ------------------------------------------------------------------ */

interface PatientListItem {
  id: string;
  phone: string;
  email: string | null;
  name: string;
  created_at: string;
  updated_at: string;
}

interface PatientDetail {
  id: string;
  phone: string;
  email: string | null;
  name: string;
  date_of_birth: string | null;
  notes: string | null;
  identity_notes: string | null;
  identity_status: string;
  created_at: string;
  updated_at: string;
}

interface DuplicatePatient {
  id: string;
  phone: string;
  email: string | null;
  name: string;
  date_of_birth: string | null;
  identity_notes: string | null;
  created_at: string;
}

interface PatientBooking {
  id: string;
  patient_name: string;
  patient_phone: string;
  patient_email: string | null;
  problem: string;
  appointment_date_bs: string;
  appointment_date_ad: string;
  appointment_time: string;
  booking_type: string;
  specialist_id: string | null;
  specialist_name: string | null;
  status: string;
  cancellation_reason: string | null;
  cancelled_at: string | null;
  created_at: string;
  booking_source: string | null;
  consultation_mode: string | null;
  privacy_preference: string | null;
  payment_preference: string | null;
  payment_status: string | null;
  counselling_reason: string | null;
  booking_reference: string | null;
  paid_amount: number | null;
  payment_reference: string | null;
  payment_note: string | null;
  paid_at: string | null;
}

const CANCEL_REASON_PRESETS = [
  "Patient requested cancellation",
  "Patient did not show up",
  "Doctor unavailable",
  "Duplicate booking",
  "Rescheduled to different date",
  "Clinic closed / holiday",
];

interface PatientVisit {
  id: string;
  booking_id: string | null;
  visit_date_ad: string;
  visit_date_bs: string;
  visit_time: string | null;
  chief_complaint: string | null;
  visit_notes: string | null;
  prescribed_medicines: string | null;
  follow_up_instructions: string | null;
  condition_summary: string | null;
  doctor_id: string | null;
  doctor_name_snapshot: string | null;
  created_at: string;
  updated_at: string;
}

interface DeletePatientSummary {
  bookings: number;
  visits: number;
  protected_bookings: number;
}

/* ------------------------------------------------------------------ */
/*  Helpers                                                            */
/* ------------------------------------------------------------------ */

function formatDate(dateStr: string) {
  return new Date(dateStr + "T00:00:00").toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function formatTime(timeStr: string) {
  const [h, m] = timeStr.split(":").map(Number);
  const suffix = h >= 12 ? "PM" : "AM";
  const hour = h % 12 || 12;
  return `${hour}:${String(m).padStart(2, "0")} ${suffix}`;
}

function formatDateTime(isoStr: string) {
  return new Date(isoStr).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function todayAD() {
  const d = new Date();
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-");
}

function nowTime() {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

const STATUS_STYLES: Record<string, string> = {
  pending: "border-amber-300 bg-amber-50 text-amber-800",
  confirmed: "border-green-300 bg-green-50 text-green-800",
  cancelled: "border-red-300 bg-red-50 text-red-800",
  completed: "border-slate-300 bg-slate-100 text-slate-700",
};

/* ------------------------------------------------------------------ */
/*  Component                                                          */
/* ------------------------------------------------------------------ */

export default function AdminPatientsPage() {
  return (
    <Suspense fallback={
      <main className="min-h-screen bg-bg-light flex items-center justify-center">
        <div className="flex items-center gap-3">
          <svg className="h-5 w-5 animate-spin text-primary" fill="none" viewBox="0 0 24 24">
            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
          </svg>
          <span className="font-body text-base text-text-secondary">Loading…</span>
        </div>
      </main>
    }>
      <AdminPatientsContent />
    </Suspense>
  );
}

function AdminPatientsContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { loading: staffLoading, profile: staffProfile, noSession, inactive, hasRole, hasPermission } = useStaffProfile();
  const [checking, setChecking] = useState(true);

  // List state
  const [patients, setPatients] = useState<PatientListItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [searchInput, setSearchInput] = useState("");

  // Detail state
  const [selectedPatient, setSelectedPatient] = useState<PatientDetail | null>(null);
  const [patientBookings, setPatientBookings] = useState<PatientBooking[]>([]);
  const [patientVisits, setPatientVisits] = useState<PatientVisit[]>([]);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  // Visit form state (Add Visit for general/manual entries)
  const [showVisitForm, setShowVisitForm] = useState(false);
  const [visitDate, setVisitDate] = useState("");
  const [visitTime, setVisitTime] = useState("");
  const [visitComplaint, setVisitComplaint] = useState("");
  const [visitNotes, setVisitNotes] = useState("");
  const [visitMedicines, setVisitMedicines] = useState("");
  const [visitFollowUp, setVisitFollowUp] = useState("");
  const [visitCondition, setVisitCondition] = useState("");
  const [savingVisit, setSavingVisit] = useState(false);
  const [visitSaveError, setVisitSaveError] = useState<string | null>(null);
  const [visitSaveSuccess, setVisitSaveSuccess] = useState(false);

  // Edit visit state
  const [editingVisit, setEditingVisit] = useState<PatientVisit | null>(null);
  const [editDate, setEditDate] = useState("");
  const [editTime, setEditTime] = useState("");
  const [editComplaint, setEditComplaint] = useState("");
  const [editNotes, setEditNotes] = useState("");
  const [editMedicines, setEditMedicines] = useState("");
  const [editFollowUp, setEditFollowUp] = useState("");
  const [editCondition, setEditCondition] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  // Clinical validation + blank-overwrite guard states
  const [visitProblemError, setVisitProblemError] = useState<string | null>(null);
  const [apVisitProblemError, setApVisitProblemError] = useState<string | null>(null);
  const [visitClinicalError, setVisitClinicalError] = useState<string | null>(null);
  const [apVisitClinicalError, setApVisitClinicalError] = useState<string | null>(null);
  const [checkupClinicalError, setCheckupClinicalError] = useState<string | null>(null);
  const [checkupBookingReason, setCheckupBookingReason] = useState<string | null>(null);
  const [checkupLoadedClinical, setCheckupLoadedClinical] = useState<string>("");
  const [confirmBlankOverwrite, setConfirmBlankOverwrite] = useState(false);

  // Checkup from booking state
  const [checkupBookingId, setCheckupBookingId] = useState<string | null>(null);
  const [checkupDate, setCheckupDate] = useState("");
  const [checkupTime, setCheckupTime] = useState("");
  const [checkupComplaint, setCheckupComplaint] = useState("");
  const [checkupNotes, setCheckupNotes] = useState("");
  const [checkupMedicines, setCheckupMedicines] = useState("");
  const [checkupFollowUp, setCheckupFollowUp] = useState("");
  const [checkupCondition, setCheckupCondition] = useState("");
  const [savingCheckup, setSavingCheckup] = useState(false);
  const [checkupError, setCheckupError] = useState<string | null>(null);
  const [checkupSuccess, setCheckupSuccess] = useState<string | null>(null);
  const [checkupHasVisit, setCheckupHasVisit] = useState(false);
  const [checkupIsExistingVisit, setCheckupIsExistingVisit] = useState(false);
  const [editIsExistingNullTime, setEditIsExistingNullTime] = useState(false);

  // Edit patient profile state
  const [showEditProfile, setShowEditProfile] = useState(false);
  const [epName, setEpName] = useState("");
  const [epPhone, setEpPhone] = useState("");
  const [epEmail, setEpEmail] = useState("");
  const [epDob, setEpDob] = useState("");
  const [epNotes, setEpNotes] = useState("");
  const [epIdentityNotes, setEpIdentityNotes] = useState("");
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);

  // Add Patient modal state
  const [showAddPatient, setShowAddPatient] = useState(false);
  const [apName, setApName] = useState("");
  const [apPhone, setApPhone] = useState("");
  const [apEmail, setApEmail] = useState("");
  const [apDob, setApDob] = useState("");
  const [apNotes, setApNotes] = useState("");
  const [apIdentityNotes, setApIdentityNotes] = useState("");
  const [savingNewPatient, setSavingNewPatient] = useState(false);
  const [addPatientError, setAddPatientError] = useState<string | null>(null);
  // Walk-in visit fields (shown after patient creation or in walk-in flow)
  const [apAddVisit, setApAddVisit] = useState(false);
  const [apVisitDate, setApVisitDate] = useState("");
  const [apVisitComplaint, setApVisitComplaint] = useState("");
  const [apVisitNotes, setApVisitNotes] = useState("");
  const [apVisitMedicines, setApVisitMedicines] = useState("");
  const [apVisitFollowUp, setApVisitFollowUp] = useState("");
  const [apVisitCondition, setApVisitCondition] = useState("");
  // Walk-in Visit for existing patient
  const [showWalkinSearch, setShowWalkinSearch] = useState(false);
  const [walkinSearchInput, setWalkinSearchInput] = useState("");
  const [walkinSearchResults, setWalkinSearchResults] = useState<PatientListItem[]>([]);
  const [walkinSearching, setWalkinSearching] = useState(false);

  // View Booking modal state (inside patient record)
  const [viewBooking, setViewBooking] = useState<PatientBooking | null>(null);
  const [viewBookingUpdating, setViewBookingUpdating] = useState(false);
  const [viewBookingError, setViewBookingError] = useState<string | null>(null);
  const [restoreFailedIds, setRestoreFailedIds] = useState<Set<string>>(new Set());

  // Payment state (view booking modal)
  const [paymentSaving, setPaymentSaving] = useState(false);
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [paymentEditOpen, setPaymentEditOpen] = useState(false);
  const [paymentAmtInput, setPaymentAmtInput] = useState("");
  const [paymentRefInput, setPaymentRefInput] = useState("");
  const [paymentNoteInput, setPaymentNoteInput] = useState("");

  // Cancel reason state (from View Booking modal)
  const [cancelBooking, setCancelBooking] = useState<PatientBooking | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelCustomReason, setCancelCustomReason] = useState("");
  const [cancellingBooking, setCancellingBooking] = useState(false);
  const [cancelBookingError, setCancelBookingError] = useState<string | null>(null);

  // Duplicate detection state
  const [duplicates, setDuplicates] = useState<DuplicatePatient[]>([]);
  const [loadingDuplicates, setLoadingDuplicates] = useState(false);
  const [showDuplicates, setShowDuplicates] = useState(false);

  // Duplicate manual search state
  const [dupSearchInput, setDupSearchInput] = useState("");
  const [dupSearchResults, setDupSearchResults] = useState<DuplicatePatient[]>([]);
  const [dupSearching, setDupSearching] = useState(false);

  // Merge state
  const [mergeTarget, setMergeTarget] = useState<DuplicatePatient | null>(null);
  const [mergingPatient, setMergingPatient] = useState(false);
  const [mergeError, setMergeError] = useState<string | null>(null);
  const [mergeSuccess, setMergeSuccess] = useState<string | null>(null);

  // Link booking state
  const [linkingBookingId, setLinkingBookingId] = useState<string | null>(null);
  const [linkPatientSearch, setLinkPatientSearch] = useState("");
  const [linkSearchResults, setLinkSearchResults] = useState<PatientListItem[]>([]);
  const [linkingInProgress, setLinkingInProgress] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);

  // Delete Patient state
  const [deletePatientOpen, setDeletePatientOpen] = useState(false);
  const [deletePatientMode, setDeletePatientMode] = useState<"safe" | "force" | null>(null);
  const [deletePatientSummary, setDeletePatientSummary] = useState<DeletePatientSummary | null>(null);
  const [deletePatientConfirmText, setDeletePatientConfirmText] = useState("");
  const [deletePatientDeleting, setDeletePatientDeleting] = useState(false);
  const [deletePatientError, setDeletePatientError] = useState<string | null>(null);
  const [deletePatientSuccess, setDeletePatientSuccess] = useState<{ title: string; detail: string } | null>(null);

  // Auth + Role check
  useEffect(() => {
    if (staffLoading) return;
    if (noSession) { router.replace("/admin/login"); return; }
    setChecking(false);
  }, [staffLoading, noSession, router]);

  // Fetch patients
  const fetchPatients = useCallback(async (term: string) => {
    setLoading(true);
    setFetchError(null);
    try {
      const url = term
        ? `/api/admin/patients?search=${encodeURIComponent(term)}`
        : "/api/admin/patients";
      const res = await adminFetch(url);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to fetch patients.");
      setPatients(json.patients ?? []);
    } catch (err) {
      setFetchError(err instanceof Error ? err.message : "An error occurred.");
    } finally {
      setLoading(false);
    }
  }, []);

  // Load patients on mount + search change
  useEffect(() => {
    if (checking) return;
    fetchPatients(search);
  }, [checking, search, fetchPatients]);

  // Fetch patient detail
  const openDetail = useCallback(async (id: string) => {
    setLoadingDetail(true);
    setDetailError(null);
    setSelectedPatient(null);
    setPatientBookings([]);
    setPatientVisits([]);
    try {
      const res = await adminFetch(`/api/admin/patients?id=${encodeURIComponent(id)}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to load patient.");
      setSelectedPatient(json.patient);
      setPatientBookings(json.bookings ?? []);
      setPatientVisits(json.visits ?? []);
    } catch (err) {
      setDetailError(err instanceof Error ? err.message : "An error occurred.");
    } finally {
      setLoadingDetail(false);
    }
  }, []);

  // Reset visit form
  const resetVisitForm = useCallback(() => {
    setVisitDate("");
    setVisitTime("");
    setVisitComplaint("");
    setVisitNotes("");
    setVisitMedicines("");
    setVisitFollowUp("");
    setVisitCondition("");
    setVisitSaveError(null);
    setVisitSaveSuccess(false);
    setVisitProblemError(null);
    setVisitClinicalError(null);
  }, [setVisitProblemError, setVisitClinicalError]);

  // Submit new visit
  const submitVisit = useCallback(async () => {
    if (!selectedPatient || !visitDate) return;
    // 1. Validate Problem (required)
    if (!visitComplaint.trim()) {
      setVisitProblemError("Please enter the problem or reason for the visit.");
      setTimeout(() => { document.getElementById("visit-complaint")?.focus(); }, 0);
      return;
    }
    setVisitProblemError(null);
    setVisitClinicalError(null); // Problem satisfies clinical requirement
    setSavingVisit(true);
    setVisitSaveError(null);
    setVisitSaveSuccess(false);
    try {
      const res = await adminFetch("/api/admin/patients/visits", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          patient_id: selectedPatient.id,
          visit_date_ad: visitDate,
          visit_time: visitTime || null,
          chief_complaint: visitComplaint.trim() || null,
          visit_notes: visitNotes.trim() || null,
          prescribed_medicines: visitMedicines.trim() || null,
          follow_up_instructions: visitFollowUp.trim() || null,
          condition_summary: visitCondition.trim() || null,
          doctor_id: staffProfile?.id || null,
          doctor_name_snapshot: staffProfile?.full_name || null,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to save visit.");
      resetVisitForm();
      setShowVisitForm(false);
      setVisitSaveSuccess(true);
      // Refresh detail
      openDetail(selectedPatient.id);
    } catch (err) {
      setVisitSaveError(err instanceof Error ? err.message : "An error occurred.");
    } finally {
      setSavingVisit(false);
    }
  }, [selectedPatient, visitDate, visitTime, visitComplaint, visitNotes, visitMedicines, visitFollowUp, visitCondition, staffProfile, resetVisitForm, openDetail, setVisitProblemError, setVisitClinicalError]);

  // Auto-open patient from URL ?id= param
  useEffect(() => {
    if (checking) return;
    const idParam = searchParams.get("id");
    if (idParam) {
      openDetail(idParam);
    }
  }, [checking, searchParams, openDetail]);

  // Active bookings: pending or confirmed
  const activeBookings = useMemo(
    () => patientBookings.filter((b) => b.status === "pending" || b.status === "confirmed"),
    [patientBookings]
  );

  // Open edit visit
  const openEditVisit = useCallback((v: PatientVisit) => {
    setEditingVisit(v);
    setEditDate(v.visit_date_ad);
    // Stored as HH:mm:ss — show HH:mm if present; empty string if null.
    const savedTime = v.visit_time ? v.visit_time.slice(0, 5) : "";
    setEditTime(savedTime);
    // Track whether the original record had no time so we can avoid inventing one on save.
    setEditIsExistingNullTime(!v.visit_time);
    setEditComplaint(v.chief_complaint || "");
    setEditNotes(v.visit_notes || "");
    setEditMedicines(v.prescribed_medicines || "");
    setEditFollowUp(v.follow_up_instructions || "");
    setEditCondition(v.condition_summary || "");
    setEditError(null);
  }, []);

  // Submit edit visit
  const submitEditVisit = useCallback(async () => {
    if (!editingVisit || !editDate || !selectedPatient) return;
    setSavingEdit(true);
    setEditError(null);
    try {
      const res = await adminFetch("/api/admin/patients/visits", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          visit_id: editingVisit.id,
          visit_date_ad: editDate,
          // Omit visit_time when the original record had null and the user left the field blank.
          ...(editTime ? { visit_time: editTime } : !editIsExistingNullTime ? { visit_time: null } : {}),
          chief_complaint: editComplaint.trim() || null,
          visit_notes: editNotes.trim() || null,
          prescribed_medicines: editMedicines.trim() || null,
          follow_up_instructions: editFollowUp.trim() || null,
          condition_summary: editCondition.trim() || null,
          doctor_id: staffProfile?.id || null,
          doctor_name_snapshot: staffProfile?.full_name || null,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to update visit.");
      setEditingVisit(null);
      openDetail(selectedPatient.id);
    } catch (err) {
      setEditError(err instanceof Error ? err.message : "An error occurred.");
    } finally {
      setSavingEdit(false);
    }
  }, [editingVisit, editDate, editTime, editIsExistingNullTime, editComplaint, editNotes, editMedicines, editFollowUp, editCondition, staffProfile, selectedPatient, openDetail]);

  // Open checkup from active booking
  const openCheckupFromBooking = useCallback(async (booking: PatientBooking) => {
    setCheckupBookingId(booking.id);
    setCheckupIsExistingVisit(false);
    setCheckupDate(todayAD());
    setCheckupTime(nowTime());
    setCheckupBookingReason(booking.problem || null);
    setCheckupComplaint(booking.problem || "");
    setCheckupNotes("");
    setCheckupMedicines("");
    setCheckupFollowUp("");
    setCheckupCondition("");
    setCheckupError(null);
    setCheckupSuccess(null);
    setCheckupHasVisit(false);
    setCheckupClinicalError(null);
    setCheckupLoadedClinical("");
    setConfirmBlankOverwrite(false);

    // Check if visit already exists
    try {
      const res = await adminFetch(`/api/admin/bookings/${booking.id}/checkup`);
      const json = await res.json();
      if (json.visit) {
        setCheckupHasVisit(true);
        setCheckupIsExistingVisit(true);
        setCheckupDate(json.visit.visit_date_ad || todayAD());
        // Preserve saved time exactly: non-null → load it; null → empty (not nowTime).
        setCheckupTime(json.visit.visit_time ? json.visit.visit_time.slice(0, 5) : "");
        const loadedComplaint = json.visit.chief_complaint || "";
        const loadedNotes = json.visit.visit_notes || "";
        const loadedMedicines = json.visit.prescribed_medicines || "";
        const loadedFollowUp = json.visit.follow_up_instructions || "";
        const loadedCondition = json.visit.condition_summary || "";
        setCheckupComplaint(loadedComplaint);
        setCheckupNotes(loadedNotes);
        setCheckupMedicines(loadedMedicines);
        setCheckupFollowUp(loadedFollowUp);
        setCheckupCondition(loadedCondition);
        setCheckupLoadedClinical([loadedComplaint, loadedNotes, loadedMedicines, loadedFollowUp, loadedCondition].map((s) => s.trim()).join(""));
      }
    } catch { /* use defaults */ }
  }, []);

  // Submit checkup from booking
  const submitCheckupFromBooking = useCallback(async (completeBooking: boolean) => {
    if (!checkupBookingId || !checkupDate) return;

    // Blank-overwrite guard for existing visits with clinical content
    if (checkupIsExistingVisit && checkupLoadedClinical.length > 0 && !confirmBlankOverwrite) {
      const currentClinical = [checkupComplaint, checkupNotes, checkupMedicines, checkupFollowUp, checkupCondition]
        .map((s) => s.trim()).join("");
      if (currentClinical.length === 0) {
        setConfirmBlankOverwrite(true);
        return;
      }
    }
    // For new visits, require at least one clinical field.
    if (!checkupIsExistingVisit) {
      const hasClinical = [checkupComplaint, checkupNotes, checkupMedicines, checkupFollowUp, checkupCondition]
        .some((s) => s.trim().length > 0);
      if (!hasClinical) {
        setCheckupClinicalError("Enter at least one clinical detail before saving this visit.");
        setTimeout(() => { document.getElementById("bk-checkup-complaint")?.focus(); }, 0);
        return;
      }
      setCheckupClinicalError(null);
    }
    setSavingCheckup(true);
    setCheckupError(null);
    setCheckupSuccess(null);
    try {
      const res = await adminFetch(`/api/admin/bookings/${checkupBookingId}/checkup`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          visit_date_ad: checkupDate,
          // Omit visit_time for existing records where the user left it blank (preserve DB null).
          ...(checkupTime ? { visit_time: checkupTime } : !checkupIsExistingVisit ? { visit_time: null } : {}),
          chief_complaint: checkupComplaint.trim() || null,
          visit_notes: checkupNotes.trim() || null,
          prescribed_medicines: checkupMedicines.trim() || null,
          follow_up_instructions: checkupFollowUp.trim() || null,
          condition_summary: checkupCondition.trim() || null,
          doctor_id: staffProfile?.id || null,
          doctor_name_snapshot: staffProfile?.full_name || null,
          complete_booking: completeBooking,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to save visit.");
      setCheckupSuccess(completeBooking ? "Visit saved and appointment completed." : "Visit record saved.");
      // Refresh detail
      if (selectedPatient) openDetail(selectedPatient.id);
    } catch (err) {
      setCheckupError(err instanceof Error ? err.message : "An error occurred.");
    } finally {
      setSavingCheckup(false);
    }
  }, [checkupBookingId, checkupDate, checkupTime, checkupIsExistingVisit, checkupLoadedClinical, confirmBlankOverwrite, checkupComplaint, checkupNotes, checkupMedicines, checkupFollowUp, checkupCondition, staffProfile, selectedPatient, openDetail, setCheckupClinicalError, setConfirmBlankOverwrite]);

  // Open edit profile
  const openEditProfile = useCallback(() => {
    if (!selectedPatient) return;
    setEpName(selectedPatient.name);
    setEpPhone(selectedPatient.phone);
    setEpEmail(selectedPatient.email || "");
    setEpDob(selectedPatient.date_of_birth || "");
    setEpNotes(selectedPatient.notes || "");
    setEpIdentityNotes(selectedPatient.identity_notes || "");
    setProfileError(null);
    setShowEditProfile(true);
  }, [selectedPatient]);

  // Submit edit profile
  const submitEditProfile = useCallback(async () => {
    if (!selectedPatient) return;
    setSavingProfile(true);
    setProfileError(null);
    try {
      const res = await adminFetch("/api/admin/patients", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: selectedPatient.id,
          name: epName.trim(),
          phone: epPhone.trim(),
          email: epEmail.trim() || null,
          date_of_birth: epDob || null,
          notes: epNotes.trim() || null,
          identity_notes: epIdentityNotes.trim() || null,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to update patient.");
      setShowEditProfile(false);
      openDetail(selectedPatient.id);
      fetchPatients(search);
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : "An error occurred.");
    } finally {
      setSavingProfile(false);
    }
  }, [selectedPatient, epName, epPhone, epEmail, epDob, epNotes, epIdentityNotes, openDetail, fetchPatients, search]);

  // Find duplicates
  const findDuplicates = useCallback(async () => {
    if (!selectedPatient) return;
    setLoadingDuplicates(true);
    setDuplicates([]);
    setShowDuplicates(true);
    setMergeSuccess(null);
    try {
      const res = await adminFetch(`/api/admin/patients?duplicates=${encodeURIComponent(selectedPatient.id)}`);
      const json = await res.json();
      if (res.ok) setDuplicates(json.duplicates ?? []);
    } catch { /* ignore */ } finally {
      setLoadingDuplicates(false);
    }
  }, [selectedPatient]);

  // Merge patients (source into current selected as target)
  const confirmMerge = useCallback(async () => {
    if (!selectedPatient || !mergeTarget) return;
    setMergingPatient(true);
    setMergeError(null);
    setMergeSuccess(null);
    try {
      const res = await adminFetch("/api/admin/patients/merge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          target_id: selectedPatient.id,
          source_id: mergeTarget.id,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to merge patients.");
      setMergeSuccess(json.message || "Patients merged successfully.");
      setMergeTarget(null);
      openDetail(selectedPatient.id);
      fetchPatients(search);
    } catch (err) {
      setMergeError(err instanceof Error ? err.message : "An error occurred.");
    } finally {
      setMergingPatient(false);
    }
  }, [selectedPatient, mergeTarget, openDetail, fetchPatients, search]);

  // Search patients for linking
  const searchForLink = useCallback(async (term: string) => {
    if (!term.trim()) { setLinkSearchResults([]); return; }
    try {
      const res = await adminFetch(`/api/admin/patients?search=${encodeURIComponent(term.trim())}`);
      const json = await res.json();
      if (res.ok) setLinkSearchResults(json.patients ?? []);
    } catch { /* ignore */ }
  }, []);

  // Link booking to patient
  const linkBookingToPatient = useCallback(async (patientId: string) => {
    if (!linkingBookingId) return;
    setLinkingInProgress(true);
    setLinkError(null);
    try {
      const res = await adminFetch(`/api/admin/bookings/${linkingBookingId}/link`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ patient_id: patientId }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to link booking.");
      setLinkingBookingId(null);
      setLinkPatientSearch("");
      setLinkSearchResults([]);
      if (selectedPatient) openDetail(selectedPatient.id);
    } catch (err) {
      setLinkError(err instanceof Error ? err.message : "An error occurred.");
    } finally {
      setLinkingInProgress(false);
    }
  }, [linkingBookingId, selectedPatient, openDetail]);

  // Update payment from View Booking modal
  const updatePayment = useCallback(async (
    bookingId: string,
    updates: {
      payment_status?: string;
      paid_amount?: number | null;
      payment_reference?: string | null;
      payment_note?: string | null;
    }
  ) => {
    setPaymentSaving(true);
    setPaymentError(null);
    try {
      const res = await adminFetch(`/api/bookings/${bookingId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(updates),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Payment update failed");
      setViewBooking((prev) => prev ? { ...prev, ...updates } : prev);
      setPatientBookings((cur) => cur.map((b) => b.id === bookingId ? { ...b, ...updates } : b));
    } catch (err) {
      setPaymentError(err instanceof Error ? err.message : "Payment update failed");
      setTimeout(() => setPaymentError(null), 6000);
    } finally {
      setPaymentSaving(false);
    }
  }, []);

  // Update booking status from View Booking modal
  const updateBookingStatusFromModal = useCallback(async (bookingId: string, newStatus: string) => {
    setViewBookingUpdating(true);
    setViewBookingError(null);
    try {
      const res = await adminFetch(`/api/bookings/${bookingId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: newStatus }),
      });
      const json = await res.json();
      if (!res.ok) {
        if (res.status === 409 && newStatus === "pending") {
          setRestoreFailedIds((cur) => new Set(cur).add(bookingId));
          throw new Error("Original slot is no longer available. Use Reschedule instead.");
        }
        throw new Error(json.error || "Update failed.");
      }
      setRestoreFailedIds((cur) => { const n = new Set(cur); n.delete(bookingId); return n; });
      setViewBooking(null);
      if (selectedPatient) openDetail(selectedPatient.id);
    } catch (err) {
      setViewBookingError(err instanceof Error ? err.message : "An error occurred.");
    } finally {
      setViewBookingUpdating(false);
    }
  }, [selectedPatient, openDetail]);

  // Open cancel booking with reason
  const openCancelBooking = useCallback((b: PatientBooking) => {
    setCancelBooking(b);
    setCancelReason("");
    setCancelCustomReason("");
    setCancelBookingError(null);
    setViewBooking(null);
  }, []);

  // Submit cancel booking with reason
  const submitCancelBooking = useCallback(async () => {
    if (!cancelBooking) return;
    setCancellingBooking(true);
    setCancelBookingError(null);
    const reason = cancelReason === "__custom__" ? cancelCustomReason.trim() : cancelReason;
    try {
      const res = await adminFetch(`/api/bookings/${cancelBooking.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "cancelled", cancellation_reason: reason || null }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Cancel failed.");
      setCancelBooking(null);
      if (selectedPatient) openDetail(selectedPatient.id);
    } catch (err) {
      setCancelBookingError(err instanceof Error ? err.message : "An error occurred.");
    } finally {
      setCancellingBooking(false);
    }
  }, [cancelBooking, cancelReason, cancelCustomReason, selectedPatient, openDetail]);

  // Manual patient search inside duplicate review
  const searchDuplicatesManually = useCallback(async (term: string) => {
    if (!term.trim() || !selectedPatient) {
      setDupSearchResults([]);
      return;
    }
    setDupSearching(true);
    try {
      const res = await adminFetch(`/api/admin/patients?search=${encodeURIComponent(term.trim())}`);
      const json = await res.json();
      if (res.ok) {
        // Filter out the current patient from results
        const results = (json.patients ?? [])
          .filter((p: PatientListItem) => p.id !== selectedPatient.id)
          .map((p: PatientListItem) => ({
            id: p.id,
            phone: p.phone,
            email: p.email,
            name: p.name,
            date_of_birth: null,
            identity_notes: null,
            created_at: p.created_at,
          }));
        setDupSearchResults(results);
      }
    } catch { /* ignore */ } finally {
      setDupSearching(false);
    }
  }, [selectedPatient]);

  // Open Add Patient modal
  const openAddPatient = useCallback((withVisit: boolean) => {
    setShowAddPatient(true);
    setApName(""); setApPhone(""); setApEmail(""); setApDob("");
    setApNotes(""); setApIdentityNotes("");
    setAddPatientError(null);
    setSavingNewPatient(false);
    setApAddVisit(withVisit);
    setApVisitDate(withVisit ? todayAD() : "");
    setApVisitComplaint(""); setApVisitNotes(""); setApVisitMedicines("");
    setApVisitFollowUp(""); setApVisitCondition("");
    setApVisitProblemError(null);
    setApVisitClinicalError(null);
    setShowWalkinSearch(false);
  }, [setApVisitProblemError, setApVisitClinicalError]);

  // Submit new patient (+ optional walk-in visit)
  const submitAddPatient = useCallback(async () => {
    if (apAddVisit) {
      // 1. Validate Problem (required)
      if (!apVisitComplaint.trim()) {
        setApVisitProblemError("Please enter the problem or reason for the visit.");
        setTimeout(() => { document.getElementById("ap-v-complaint")?.focus(); }, 0);
        return;
      }
      setApVisitProblemError(null);
      setApVisitClinicalError(null); // Problem satisfies clinical requirement
    }
    setSavingNewPatient(true);
    setAddPatientError(null);
    try {
      const res = await adminFetch("/api/admin/patients", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: apName.trim(),
          phone: apPhone.trim(),
          email: apEmail.trim() || null,
          date_of_birth: apDob || null,
          notes: apNotes.trim() || null,
          identity_notes: apIdentityNotes.trim() || null,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to create patient.");
      const newPatientId = json.patient.id;

      // If walk-in visit is included, create it
      if (apAddVisit && apVisitDate) {
        const vRes = await adminFetch("/api/admin/patients/visits", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            patient_id: newPatientId,
            visit_date_ad: apVisitDate,
            chief_complaint: apVisitComplaint.trim() || null,
            visit_notes: apVisitNotes.trim() || null,
            prescribed_medicines: apVisitMedicines.trim() || null,
            follow_up_instructions: apVisitFollowUp.trim() || null,
            condition_summary: apVisitCondition.trim() || null,
            doctor_id: staffProfile?.id || null,
            doctor_name_snapshot: staffProfile?.full_name || null,
          }),
        });
        const vJson = await vRes.json();
        if (!vRes.ok) throw new Error(vJson.error || "Patient created but failed to save visit.");
      }

      setShowAddPatient(false);
      fetchPatients(search);
      openDetail(newPatientId);
    } catch (err) {
      setAddPatientError(err instanceof Error ? err.message : "An error occurred.");
    } finally {
      setSavingNewPatient(false);
    }
  }, [apName, apPhone, apEmail, apDob, apNotes, apIdentityNotes, apAddVisit, apVisitDate, apVisitComplaint, apVisitNotes, apVisitMedicines, apVisitFollowUp, apVisitCondition, staffProfile, fetchPatients, search, openDetail, setApVisitProblemError, setApVisitClinicalError]);

  // Search for existing patient in walk-in flow
  const searchWalkinPatient = useCallback(async (term: string) => {
    if (!term.trim()) { setWalkinSearchResults([]); return; }
    setWalkinSearching(true);
    try {
      const res = await adminFetch(`/api/admin/patients?search=${encodeURIComponent(term.trim())}`);
      const json = await res.json();
      if (res.ok) setWalkinSearchResults(json.patients ?? []);
    } catch { /* ignore */ } finally {
      setWalkinSearching(false);
    }
  }, []);

  // Select existing patient for walk-in visit → open their record and show visit form
  const openWalkinVisitForPatient = useCallback(async (patientId: string) => {
    setShowWalkinSearch(false);
    setWalkinSearchInput("");
    setWalkinSearchResults([]);
    await openDetail(patientId);
    // After opening detail, show the visit form
    resetVisitForm();
    setVisitDate(todayAD());
    setShowVisitForm(true);
  }, [openDetail, resetVisitForm]);

  // Open delete patient modal — UX pre-check from loaded state only
  // The server always revalidates independently via the RPC.
  const handleDeletePatientOpen = useCallback(() => {
    if (!selectedPatient) return;
    const hasVisits = patientVisits.length > 0;
    const hasUnsafeBooking = patientBookings.some((b) => {
      if (b.status !== "cancelled" && b.status !== "pending") return true;
      if (b.payment_status != null && !["unpaid", "failed"].includes(b.payment_status)) return true;
      if (b.paid_amount != null && b.paid_amount > 0) return true;
      if (b.payment_reference != null) return true;
      if (b.payment_note != null) return true;
      if (b.paid_at != null) return true;
      return false;
    });
    setDeletePatientMode(!hasVisits && !hasUnsafeBooking ? "safe" : "force");
    setDeletePatientSummary(null);
    setDeletePatientConfirmText("");
    setDeletePatientError(null);
    setDeletePatientOpen(true);
  }, [selectedPatient, patientVisits, patientBookings]);

  // Confirm delete patient — server always revalidates live DB state
  const handleDeletePatientConfirm = useCallback(async () => {
    if (!selectedPatient || !deletePatientMode) return;
    setDeletePatientDeleting(true);
    setDeletePatientError(null);
    try {
      const res = await adminFetch(
        `/api/admin/patients?id=${selectedPatient.id}`,
        {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ force: deletePatientMode === "force" }),
        }
      );
      const json = await res.json();
      if (res.status === 409 && json.summary) {
        // Server confirms safe-delete is blocked — upgrade to force confirmation
        setDeletePatientMode("force");
        setDeletePatientSummary(json.summary as DeletePatientSummary);
        setDeletePatientConfirmText("");
        return;
      }
      if (res.status === 404) {
        setDeletePatientError("This patient no longer exists or may already have been deleted.");
        return;
      }
      if (res.status === 403) {
        setDeletePatientError("You do not have permission to delete patients.");
        return;
      }
      if (!json.success) {
        setDeletePatientError("Patient could not be deleted. Please try again.");
        return;
      }
      // Build success message from actual server-returned counts
      const bookingsDeleted: number = json.bookings_deleted ?? 0;
      const visitsDeleted: number = json.visits_deleted ?? 0;
      let title: string;
      let detail: string;
      if (json.mode === "force") {
        title = "Patient and all associated records were permanently deleted";
        const bookingPart =
          bookingsDeleted === 0 ? null :
          bookingsDeleted === 1 ? "1 booking was removed" :
          `${bookingsDeleted} bookings were removed`;
        const visitPart =
          visitsDeleted === 0 ? null :
          visitsDeleted === 1 ? "1 clinical visit was removed" :
          `${visitsDeleted} clinical visits were removed`;
        const parts = [bookingPart, visitPart].filter(Boolean);
        detail = parts.length === 0 ? "No linked records were present." : parts.join(" and ") + ".";
      } else {
        title = "Patient deleted successfully";
        detail =
          bookingsDeleted === 0 ? "No linked bookings were present." :
          bookingsDeleted === 1 ? "1 booking was removed." :
          `${bookingsDeleted} bookings were removed.`;
      }
      setDeletePatientOpen(false);
      setSelectedPatient(null);
      setDeletePatientSuccess({ title, detail });
      setTimeout(() => setDeletePatientSuccess(null), 6000);
      fetchPatients(search);
    } catch {
      setDeletePatientError("Patient could not be deleted. Please try again.");
    } finally {
      setDeletePatientDeleting(false);
    }
  }, [selectedPatient, deletePatientMode, fetchPatients, search]);

  // Search handler
  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    setSearch(searchInput.trim());
  };

  if (checking) {
    return (
      <main className="min-h-screen bg-bg-light flex items-center justify-center">
        <div className="flex items-center gap-3">
          <svg className="h-5 w-5 animate-spin text-primary" fill="none" viewBox="0 0 24 24">
            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
          </svg>
          <span className="font-body text-base text-text-secondary">Loading…</span>
        </div>
      </main>
    );
  }

  /* ---- Inactive staff gate ---- */
  if (inactive) return <AdminInactive />;

  /* ---- Permission guard ---- */
  if (staffProfile && !hasPermission("patients")) {
    return <AdminAccessDenied message="You do not have permission to access patient records." />;
  }

  // Linked specialists must record visits through the Specialist Bookings checkup workflow.
  const isLinkedSpecialist = staffProfile?.role !== "owner" && (staffProfile?.specialistIds?.length ?? 0) > 0;
  // Patient Visits is optional for linked specialists; generic visit UI is shown only when enabled.
  const canAccessPatientVisits = !isLinkedSpecialist || hasPermission("patient_visits");

  return (
    <>
      <AdminPageHeader title="Patient Records" description="Search and manage patient information and visit history." />

      <div className="mx-auto max-w-7xl">
        {/* Delete patient success banner */}
        {deletePatientSuccess && (
          <div className="mb-6 flex items-start gap-3 rounded-2xl border border-green-300 bg-green-50 px-5 py-4">
            <svg className="mt-0.5 h-5 w-5 flex-shrink-0 text-green-600" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
            <div className="min-w-0">
              <p className="font-body text-sm font-semibold text-green-800">{deletePatientSuccess.title}</p>
              <p className="font-body text-xs text-green-700 mt-0.5">{deletePatientSuccess.detail}</p>
            </div>
            <button
              onClick={() => setDeletePatientSuccess(null)}
              aria-label="Dismiss"
              className="ml-auto flex-shrink-0 rounded p-0.5 text-green-600 hover:bg-green-100 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-500"
            >
              <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        )}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* ===== Left: Patient List ===== */}
          <div className="lg:col-span-1">
            {/* Search */}
            <form onSubmit={handleSearch} className="mb-4">
              <label htmlFor="patient-search" className="sr-only">Search patients</label>
              <div className="relative">
                <input
                  id="patient-search"
                  type="text"
                  placeholder="Search by name, phone, or email…"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  className="w-full rounded-lg border border-border bg-white px-4 py-2.5 pl-10 font-body text-sm text-text-primary placeholder:text-text-secondary/60 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary"
                />
                <svg className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-text-secondary" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z" />
                </svg>
              </div>
            </form>

            {/* Action buttons */}
            <div className="flex gap-2 mb-4">
              {/* Linked specialists cannot create patients via the generic endpoint. */}
              {!isLinkedSpecialist && (
                <button
                  onClick={() => openAddPatient(false)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-2 font-body text-sm font-semibold text-white hover:bg-primary/90 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M19 7.5v3m0 0v3m0-3h3m-3 0h-3m-2.25-4.125a3.375 3.375 0 11-6.75 0 3.375 3.375 0 016.75 0zM4 19.235v-.11a6.375 6.375 0 0112.75 0v.109A12.318 12.318 0 0110.374 21c-2.331 0-4.512-.645-6.374-1.766z" />
                  </svg>
                  Add Patient
                </button>
              )}
              <button
                onClick={() => {
                  if (isLinkedSpecialist) {
                    router.push("/admin/specialist-bookings");
                  } else {
                    setShowWalkinSearch(true);
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-2 font-body text-sm font-semibold text-white hover:bg-accent-hover transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
                </svg>
                {isLinkedSpecialist ? "Specialist Walk-in" : "Walk-in Visit"}
              </button>
            </div>

            {/* Error */}
            {fetchError && (
              <div className="mb-4 rounded-lg border border-danger/40 bg-danger/10 px-4 py-3">
                <p className="font-body text-sm text-danger">{fetchError}</p>
              </div>
            )}

            {/* Loading */}
            {loading && (
              <div className="flex items-center justify-center py-12">
                <svg className="h-5 w-5 animate-spin text-primary" fill="none" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
                </svg>
                <span className="ml-2 font-body text-sm text-text-secondary">Loading patients…</span>
              </div>
            )}

            {/* Empty state */}
            {!loading && !fetchError && patients.length === 0 && (
              <div className="rounded-2xl border border-border bg-white p-8 text-center">
                <svg className="mx-auto h-10 w-10 text-text-secondary/50" fill="none" stroke="currentColor" strokeWidth={1.5} viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M15 19.128a9.38 9.38 0 002.625.372 9.337 9.337 0 004.121-.952 4.125 4.125 0 00-7.533-2.493M15 19.128v-.003c0-1.113-.285-2.16-.786-3.07M15 19.128v.106A12.318 12.318 0 018.624 21c-2.331 0-4.512-.645-6.374-1.766l-.001-.109a6.375 6.375 0 0111.964-1.053M12 6.375a3.375 3.375 0 11-6.75 0 3.375 3.375 0 016.75 0zm8.25 2.25a2.625 2.625 0 11-5.25 0 2.625 2.625 0 015.25 0z" />
                </svg>
                <p className="mt-3 font-body text-sm text-text-secondary">
                  {search ? "No patients match your search." : "No patients yet."}
                </p>
                {search && (
                  <button
                    onClick={() => { setSearchInput(""); setSearch(""); }}
                    className="mt-3 font-body text-sm font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded"
                  >
                    Clear search
                  </button>
                )}
              </div>
            )}

            {/* Patient list */}
            {!loading && patients.length > 0 && (
              <div className="space-y-2 max-h-[calc(100vh-220px)] overflow-y-auto pr-1">
                {patients.map((p) => (
                  <button
                    key={p.id}
                    onClick={() => openDetail(p.id)}
                    className={[
                      "w-full text-left rounded-xl border bg-white p-4 transition-colors hover:border-primary/40 hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                      selectedPatient?.id === p.id ? "border-primary bg-primary/5" : "border-border",
                    ].join(" ")}
                  >
                    <p className="font-body text-sm font-semibold text-text-primary truncate">{p.name}</p>
                    <p className="font-body text-xs text-text-secondary mt-0.5">{p.phone}</p>
                    {p.email && <p className="font-body text-xs text-text-secondary truncate">{p.email}</p>}
                    <p className="font-body text-xs text-text-secondary/70 mt-1">Registered {formatDateTime(p.created_at)}</p>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* ===== Right: Patient Detail ===== */}
          <div className="lg:col-span-2">
            {/* No selection */}
            {!selectedPatient && !loadingDetail && !detailError && (
              <div className="rounded-2xl border border-border bg-white p-12 text-center">
                <svg className="mx-auto h-12 w-12 text-text-secondary/40" fill="none" stroke="currentColor" strokeWidth={1.5} viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 6a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0zM4.501 20.118a7.5 7.5 0 0114.998 0A17.933 17.933 0 0112 21.75c-2.676 0-5.216-.584-7.499-1.632z" />
                </svg>
                <p className="mt-3 font-body text-base text-text-secondary">Select a patient to view details</p>
              </div>
            )}

            {/* Loading detail */}
            {loadingDetail && (
              <div className="rounded-2xl border border-border bg-white p-12 flex items-center justify-center">
                <svg className="h-5 w-5 animate-spin text-primary" fill="none" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
                </svg>
                <span className="ml-2 font-body text-sm text-text-secondary">Loading patient details…</span>
              </div>
            )}

            {/* Detail error */}
            {detailError && (
              <div className="rounded-2xl border border-danger/40 bg-danger/10 p-6">
                <p className="font-body text-sm text-danger">{detailError}</p>
              </div>
            )}

            {/* Patient detail */}
            {selectedPatient && !loadingDetail && (
              <div className="space-y-6">
                {/* Profile card */}
                <div className="rounded-2xl border border-border bg-white p-6 shadow-sm">
                  <div className="flex items-center justify-between mb-4">
                    <h2 className="font-heading text-lg font-bold text-text-primary">Patient Profile</h2>
                    <div className="flex gap-2">
                      {!isLinkedSpecialist && (
                        <button
                          onClick={openEditProfile}
                          className="rounded-md border border-border bg-white px-2.5 py-1 font-body text-xs font-semibold text-text-secondary hover:text-primary hover:border-primary/40 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                        >
                          Edit
                        </button>
                      )}
                      {!isLinkedSpecialist && (
                        <button
                          onClick={findDuplicates}
                          disabled={loadingDuplicates}
                          className="rounded-md border border-amber-300 bg-amber-50 px-2.5 py-1 font-body text-xs font-semibold text-amber-700 hover:bg-amber-100 transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
                        >
                          {loadingDuplicates ? "Searching…" : "Find Duplicates"}
                      </button>
                      )}
                    </div>
                  </div>
                  {/* Identity status badge */}
                  {selectedPatient.identity_status && selectedPatient.identity_status !== "normal" && (
                    <div className="mb-4">
                      {selectedPatient.identity_status === "shared_contact" && (
                        <span className="inline-block rounded-full border border-blue-200 bg-blue-50 px-3 py-0.5 font-body text-xs font-semibold text-blue-700">Shared Phone</span>
                      )}
                      {selectedPatient.identity_status === "possible_duplicate" && (
                        <span className="inline-block rounded-full border border-amber-200 bg-amber-50 px-3 py-0.5 font-body text-xs font-semibold text-amber-700">Possible Duplicate</span>
                      )}
                      {selectedPatient.identity_status === "needs_review" && (
                        <span className="inline-block rounded-full border border-red-200 bg-red-50 px-3 py-0.5 font-body text-xs font-semibold text-red-700">Needs Review</span>
                      )}
                    </div>
                  )}

                  <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3 font-body text-sm">
                    <div>
                      <dt className="font-semibold text-text-secondary">Name</dt>
                      <dd className="text-text-primary mt-0.5">{selectedPatient.name}</dd>
                    </div>
                    <div>
                      <dt className="font-semibold text-text-secondary">Phone</dt>
                      <dd className="text-text-primary mt-0.5">{selectedPatient.phone}</dd>
                    </div>
                    <div>
                      <dt className="font-semibold text-text-secondary">Email</dt>
                      <dd className="text-text-primary mt-0.5">{selectedPatient.email || "—"}</dd>
                    </div>
                    <div>
                      <dt className="font-semibold text-text-secondary">Date of Birth</dt>
                      <dd className="text-text-primary mt-0.5">
                        {selectedPatient.date_of_birth ? formatDate(selectedPatient.date_of_birth) : "—"}
                      </dd>
                    </div>
                    {selectedPatient.notes && (
                      <div className="sm:col-span-2">
                        <dt className="font-semibold text-text-secondary">General Patient Notes</dt>
                        <dd className="text-text-primary mt-0.5 whitespace-pre-wrap">{selectedPatient.notes}</dd>
                      </div>
                    )}
                    {selectedPatient.identity_notes && (
                      <div className="sm:col-span-2">
                        <dt className="font-semibold text-amber-700">Identity / Contact Notes</dt>
                        <dd className="text-text-primary mt-0.5 whitespace-pre-wrap">{selectedPatient.identity_notes}</dd>
                      </div>
                    )}
                    <div>
                      <dt className="font-semibold text-text-secondary">Registered</dt>
                      <dd className="text-text-primary mt-0.5">{formatDateTime(selectedPatient.created_at)}</dd>
                    </div>
                  </dl>
                </div>

                {/* Duplicates panel */}
                {showDuplicates && (
                  <div className="rounded-2xl border border-amber-300 bg-amber-50 p-6 shadow-sm">
                    <div className="flex items-center justify-between mb-2">
                      <h2 className="font-heading text-base font-bold text-amber-800">Duplicate Review</h2>
                      <button onClick={() => { setShowDuplicates(false); setMergeSuccess(null); setDupSearchInput(""); setDupSearchResults([]); }} className="rounded p-1 text-amber-700 hover:bg-amber-100 transition-colors">
                        <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
                      </button>
                    </div>
                    <p className="font-body text-xs text-amber-700 mb-4">
                      These are <strong>suggestions only</strong>. The system does not automatically merge records. Review each match carefully and decide whether to merge or keep separate.
                    </p>
                    {mergeSuccess && (
                      <div className="mb-3 rounded-lg border border-green-300 bg-green-50 px-4 py-3">
                        <p className="font-body text-sm text-green-800">{mergeSuccess}</p>
                      </div>
                    )}
                    {mergeError && (
                      <div className="mb-3 rounded-lg border border-danger/40 bg-danger/10 px-4 py-3">
                        <p className="font-body text-sm text-danger">{mergeError}</p>
                      </div>
                    )}

                    {/* Auto-detected duplicates */}
                    <p className="font-body text-xs font-semibold uppercase tracking-wider text-amber-800 mb-2">Auto-detected matches</p>
                    {loadingDuplicates ? (
                      <p className="font-body text-sm text-amber-700 mb-4">Searching…</p>
                    ) : duplicates.length === 0 ? (
                      <p className="font-body text-sm text-amber-700 mb-4">No potential duplicates found automatically.</p>
                    ) : (
                      <div className="space-y-3 mb-4">
                        {duplicates.map((d) => (
                          <div key={d.id} className="rounded-xl border border-amber-200 bg-white p-3">
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0 flex-1">
                                <p className="font-body text-sm font-semibold text-text-primary">{d.name}</p>
                                <p className="font-body text-xs text-text-secondary">{d.phone}{d.email ? ` · ${d.email}` : ""}</p>
                                {d.date_of_birth && <p className="font-body text-xs text-text-secondary">DOB: {formatDate(d.date_of_birth)}</p>}
                                {d.identity_notes && <p className="font-body text-xs text-amber-700 mt-0.5">{d.identity_notes}</p>}
                              </div>
                              <div className="flex flex-shrink-0 gap-2">
                                <a
                                  href={`/admin/patients?id=${d.id}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="rounded-lg bg-primary/10 border border-primary/30 px-2.5 py-1.5 font-body text-xs font-semibold text-primary hover:bg-primary/20 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                                >
                                  Compare
                                </a>
                                <button
                                  onClick={() => { setMergeTarget(d); setMergeError(null); }}
                                  disabled={mergingPatient}
                                  className="rounded-lg bg-red-50 border border-red-300 px-2.5 py-1.5 font-body text-xs font-semibold text-red-700 hover:bg-red-100 transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
                                >
                                  Merge
                                </button>
                              </div>
                            </div>
                            {/* Comparison summary */}
                            {selectedPatient && (
                              <div className="mt-2 pt-2 border-t border-amber-100 grid grid-cols-2 gap-x-4 gap-y-1 font-body text-xs">
                                <div><span className="font-semibold text-text-secondary">This patient:</span></div>
                                <div><span className="font-semibold text-text-secondary">Match:</span></div>
                                <div className="text-text-primary">{selectedPatient.name}</div>
                                <div className="text-text-primary">{d.name}</div>
                                <div className="text-text-primary">{selectedPatient.phone}</div>
                                <div className="text-text-primary">{d.phone}</div>
                                <div className="text-text-primary">{selectedPatient.email || "—"}</div>
                                <div className="text-text-primary">{d.email || "—"}</div>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Manual patient search */}
                    <div className="border-t border-amber-200 pt-4">
                      <p className="font-body text-xs font-semibold uppercase tracking-wider text-amber-800 mb-2">Manual search</p>
                      <p className="font-body text-xs text-amber-700 mb-2">Search by name, phone, email, or date of birth to find a specific patient to compare or merge.</p>
                      <div className="flex gap-2 mb-3">
                        <label htmlFor="dup-search" className="sr-only">Search patients</label>
                        <input
                          id="dup-search"
                          type="text"
                          value={dupSearchInput}
                          onChange={(e) => setDupSearchInput(e.target.value)}
                          onKeyDown={(e) => { if (e.key === "Enter") searchDuplicatesManually(dupSearchInput); }}
                          placeholder="Name, phone, email, DOB…"
                          className="flex-1 rounded-lg border border-amber-300 bg-white px-3 py-1.5 font-body text-sm text-text-primary placeholder:text-text-secondary/60 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary"
                        />
                        <button
                          onClick={() => searchDuplicatesManually(dupSearchInput)}
                          disabled={dupSearching || !dupSearchInput.trim()}
                          className="rounded-lg bg-amber-600 px-3 py-1.5 font-body text-xs font-semibold text-white hover:bg-amber-700 transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
                        >
                          {dupSearching ? "Searching…" : "Search"}
                        </button>
                      </div>
                      {dupSearchResults.length > 0 && (
                        <div className="space-y-2">
                          {dupSearchResults.map((d) => (
                            <div key={d.id} className="rounded-xl border border-amber-200 bg-white p-3">
                              <div className="flex items-start justify-between gap-3">
                                <div className="min-w-0 flex-1">
                                  <p className="font-body text-sm font-semibold text-text-primary">{d.name}</p>
                                  <p className="font-body text-xs text-text-secondary">{d.phone}{d.email ? ` · ${d.email}` : ""}</p>
                                </div>
                                <div className="flex flex-shrink-0 gap-2">
                                  <a
                                    href={`/admin/patients?id=${d.id}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="rounded-lg bg-primary/10 border border-primary/30 px-2.5 py-1.5 font-body text-xs font-semibold text-primary hover:bg-primary/20 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                                  >
                                    Compare
                                  </a>
                                  <button
                                    onClick={() => { setMergeTarget(d); setMergeError(null); }}
                                    disabled={mergingPatient}
                                    className="rounded-lg bg-red-50 border border-red-300 px-2.5 py-1.5 font-body text-xs font-semibold text-red-700 hover:bg-red-100 transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
                                  >
                                    Merge
                                  </button>
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                      {dupSearchInput.trim() && !dupSearching && dupSearchResults.length === 0 && (
                        <p className="font-body text-sm text-amber-700">No patients found for this search.</p>
                      )}
                    </div>
                  </div>
                )}

                {/* Active Bookings */}
                {activeBookings.length > 0 && (
                  <div className="rounded-2xl border border-primary/30 bg-primary/5 p-6 shadow-sm">
                    <h2 className="font-heading text-lg font-bold text-text-primary mb-4">Active Bookings</h2>
                    {activeBookings.length > 1 && (
                      <div className="mb-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-2">
                        <p className="font-body text-xs font-semibold text-amber-700">This patient has {activeBookings.length} active bookings. Review for possible duplicates.</p>
                      </div>
                    )}
                    <div className="space-y-3">
                      {activeBookings.map((b) => {
                        const hasLinkedVisit = patientVisits.some((v) => v.booking_id === b.id);
                        return (
                          <div key={b.id} className="flex items-center justify-between gap-3 rounded-xl border border-border bg-white p-4">
                            <div className="min-w-0 flex-1">
                              <p className="font-body text-sm font-semibold text-text-primary">
                                {formatBS(b.appointment_date_ad)} <span className="font-normal text-xs text-text-secondary">({formatDate(b.appointment_date_ad)})</span> at {formatTime(b.appointment_time)}
                              </p>
                              <p className="font-body text-xs text-text-secondary truncate">{b.problem}</p>
                              {b.booking_reference && (
                                <p className="font-mono text-xs text-text-secondary mt-0.5">{b.booking_reference}</p>
                              )}
                              <div className="mt-1 flex flex-wrap gap-1">
                                <span className={`inline-block rounded-full border px-2.5 py-0.5 text-xs font-semibold capitalize ${STATUS_STYLES[b.status] || ""}`}>
                                  {b.status}
                                </span>
                                <span className="inline-block rounded-full border border-border bg-bg-light px-2.5 py-0.5 text-xs font-semibold capitalize text-text-secondary">
                                  {b.payment_status ?? "unpaid"}
                                </span>
                                {b.booking_type === "specialist" && (
                                  <span className="inline-block rounded-full border border-purple-200 bg-purple-50 px-2.5 py-0.5 text-xs font-semibold text-purple-700">
                                    {b.specialist_name || "Specialist"}
                                  </span>
                                )}
                                {b.booking_type === "counselling" && (
                                  <span className="inline-block rounded-full border border-teal-200 bg-teal-50 px-2.5 py-0.5 text-xs font-semibold text-teal-700">Private Counselling</span>
                                )}
                                {b.booking_source === "walk_in" && (
                                  <span className="inline-block rounded-full border border-orange-200 bg-orange-50 px-2.5 py-0.5 text-xs font-semibold text-orange-700">Walk-in</span>
                                )}
                              </div>
                            </div>
                            <div className="flex flex-shrink-0 gap-2">
                              {b.status === "confirmed" && (
                                <button
                                  onClick={() => openCheckupFromBooking(b)}
                                  className="rounded-lg bg-primary px-3 py-1.5 font-body text-xs font-semibold text-white hover:bg-primary/90 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                                >
                                  {hasLinkedVisit ? "Continue Checkup" : "Start Checkup"}
                                </button>
                              )}
                              <button
                                onClick={() => { setViewBooking(b); setViewBookingError(null); setPaymentEditOpen(false); setPaymentError(null); }}
                                className="rounded-lg border border-border bg-white px-3 py-1.5 font-body text-xs font-semibold text-text-primary hover:bg-bg-light transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                              >
                                View
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Booking history */}
                <div className="rounded-2xl border border-border bg-white p-6 shadow-sm">
                  <h2 className="font-heading text-lg font-bold text-text-primary mb-4">Booking History</h2>
                  {patientBookings.length === 0 ? (
                    <p className="font-body text-sm text-text-secondary">No linked bookings yet.</p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left font-body text-sm">
                        <thead>
                          <tr className="border-b border-border">
                            <th className="pb-2 pr-4 font-semibold text-text-secondary">Date</th>
                            <th className="pb-2 pr-4 font-semibold text-text-secondary">Time</th>
                            <th className="pb-2 pr-4 font-semibold text-text-secondary">Type</th>
                            <th className="pb-2 pr-4 font-semibold text-text-secondary">Reference</th>
                            <th className="pb-2 pr-4 font-semibold text-text-secondary">Problem</th>
                            <th className="pb-2 pr-4 font-semibold text-text-secondary">Status</th>
                            <th className="pb-2 pr-4 font-semibold text-text-secondary">Payment</th>
                            <th className="pb-2 font-semibold text-text-secondary"></th>
                          </tr>
                        </thead>
                        <tbody>
                          {patientBookings.map((b) => (
                            <tr key={b.id} className="border-b border-border/50 last:border-0">
                              <td className="py-2 pr-4 text-text-primary whitespace-nowrap">{formatBS(b.appointment_date_ad)} <span className="text-text-secondary text-xs">({formatDate(b.appointment_date_ad)})</span></td>
                              <td className="py-2 pr-4 text-text-primary whitespace-nowrap">{formatTime(b.appointment_time)}</td>
                              <td className="py-2 pr-4">
                                <div className="flex flex-col gap-0.5">
                                  {b.booking_type === "specialist" ? (
                                    <>
                                      <span className="inline-block rounded-full border border-purple-200 bg-purple-50 px-2.5 py-0.5 text-xs font-semibold text-purple-700">Specialist</span>
                                      {b.specialist_name && <span className="text-[10px] text-purple-600 truncate max-w-[140px]" title={b.specialist_name}>{b.specialist_name}</span>}
                                      {b.booking_source === "walk_in" && <span className="inline-block rounded-full border border-orange-200 bg-orange-50 px-2 py-0.5 text-[10px] font-semibold text-orange-700">Walk-in</span>}
                                    </>
                                  ) : b.booking_type === "counselling" ? (
                                    <span className="inline-block rounded-full border border-teal-200 bg-teal-50 px-2.5 py-0.5 text-xs font-semibold text-teal-700">Private Counselling</span>
                                  ) : (
                                    <span className="inline-block rounded-full border border-border bg-bg-light px-2.5 py-0.5 text-xs font-semibold text-text-secondary">Regular</span>
                                  )}
                                </div>
                              </td>
                              <td className="py-2 pr-4">
                                {b.booking_reference
                                  ? <span className="font-mono text-xs text-text-secondary">{b.booking_reference}</span>
                                  : <span className="text-text-secondary text-xs">—</span>}
                              </td>
                              <td className="py-2 pr-4 text-text-primary max-w-[200px] truncate">{b.problem}</td>
                              <td className="py-2 pr-4">
                                <span className={`inline-block rounded-full border px-2.5 py-0.5 text-xs font-semibold capitalize ${STATUS_STYLES[b.status] || ""}`}>
                                  {b.status}
                                </span>
                                {b.status === "cancelled" && b.cancellation_reason && (
                                  <p className="mt-0.5 text-xs text-red-600 max-w-[180px] truncate" title={b.cancellation_reason}>{b.cancellation_reason}</p>
                                )}
                              </td>
                              <td className="py-2 pr-4">
                                <span className="inline-block rounded-full border border-border bg-bg-light px-2.5 py-0.5 text-xs font-semibold capitalize text-text-secondary">
                                  {b.payment_status ?? "unpaid"}
                                </span>
                              </td>
                              <td className="py-2">
                                <button
                                  onClick={() => { setViewBooking(b); setViewBookingError(null); setPaymentEditOpen(false); setPaymentError(null); }}
                                  className="rounded-lg border border-border bg-white px-3 py-1 font-body text-xs font-semibold text-text-primary hover:bg-bg-light transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                                >
                                  View
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                {/* Visit history */}
                <div className="rounded-2xl border border-border bg-white p-6 shadow-sm">
                  <div className="flex items-center justify-between mb-4">
                    <h2 className="font-heading text-lg font-bold text-text-primary">Visit History</h2>
                    {!showVisitForm && canAccessPatientVisits && (
                      <button
                        onClick={() => { resetVisitForm(); setShowVisitForm(true); }}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 font-body text-sm font-semibold text-white hover:bg-primary/90 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                      >
                        <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
                        </svg>
                        Add Visit
                      </button>
                    )}
                  </div>

                  {/* Visit save success */}
                  {visitSaveSuccess && (
                    <div className="mb-4 rounded-lg border border-green-300 bg-green-50 px-4 py-3">
                      <p className="font-body text-sm text-green-800">Visit record saved successfully.</p>
                    </div>
                  )}

                  {/* Add visit form */}
                  {showVisitForm && (
                    <div className="mb-6 rounded-xl border border-primary/30 bg-primary/5 p-5">
                      <h3 className="font-heading text-base font-bold text-text-primary mb-4">New Visit Record</h3>
                      <div className="space-y-4">
                        <p className="font-body text-xs text-text-secondary">Enter at least one clinical detail.</p>
                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <label htmlFor="visit-date" className="block font-body text-sm font-semibold text-text-secondary mb-1">
                              Visit Date <span className="text-danger">*</span>
                            </label>
                            <input
                              id="visit-date"
                              type="date"
                              value={visitDate}
                              onChange={(e) => setVisitDate(e.target.value)}
                              className="w-full rounded-lg border border-border bg-white px-3 py-2 font-body text-sm text-text-primary focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary"
                            />
                          </div>
                          <div>
                            <label htmlFor="visit-time" className="block font-body text-sm font-semibold text-text-secondary mb-1">Visit Time</label>
                            <input
                              id="visit-time"
                              type="time"
                              value={visitTime}
                              onChange={(e) => setVisitTime(e.target.value)}
                              className="w-full rounded-lg border border-border bg-white px-3 py-2 font-body text-sm text-text-primary focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary"
                            />
                          </div>
                        </div>
                        <div>
                          <label htmlFor="visit-complaint" className="block font-body text-sm font-semibold text-text-secondary mb-1">
                            Problem / Reason for Visit <span className="text-danger" aria-hidden="true">*</span>
                          </label>
                          <input
                            id="visit-complaint"
                            type="text"
                            value={visitComplaint}
                            onChange={(e) => {
                              setVisitComplaint(e.target.value);
                              if (visitProblemError) setVisitProblemError(null);
                              if (e.target.value.trim() && visitClinicalError) setVisitClinicalError(null);
                            }}
                            placeholder="e.g. Headache, follow-up check"
                            aria-required="true"
                            aria-invalid={!!visitProblemError}
                            aria-describedby={visitProblemError ? "visit-complaint-error" : undefined}
                            className={`w-full rounded-lg border bg-white px-3 py-2 font-body text-sm text-text-primary placeholder:text-text-secondary/60 focus:outline-none focus:ring-2 ${visitProblemError ? "border-red-400 focus:ring-red-400" : "border-border focus:border-primary focus:ring-primary"}`}
                          />
                          {visitProblemError && (
                            <p id="visit-complaint-error" className="mt-1 font-body text-xs text-danger" role="alert">{visitProblemError}</p>
                          )}
                        </div>
                        <div>
                          <label htmlFor="visit-notes" className="block font-body text-sm font-semibold text-text-secondary mb-1">Doctor Notes</label>
                          <textarea
                            id="visit-notes"
                            rows={3}
                            value={visitNotes}
                            onChange={(e) => setVisitNotes(e.target.value)}
                            placeholder="Examination findings, diagnosis…"
                            className="w-full rounded-lg border border-border bg-white px-3 py-2 font-body text-sm text-text-primary placeholder:text-text-secondary/60 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary resize-y"
                          />
                        </div>
                        <div>
                          <label htmlFor="visit-medicines" className="block font-body text-sm font-semibold text-text-secondary mb-1">Prescribed Medicines</label>
                          <textarea
                            id="visit-medicines"
                            rows={2}
                            value={visitMedicines}
                            onChange={(e) => setVisitMedicines(e.target.value)}
                            placeholder="Medicine name, dosage, duration…"
                            className="w-full rounded-lg border border-border bg-white px-3 py-2 font-body text-sm text-text-primary placeholder:text-text-secondary/60 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary resize-y"
                          />
                        </div>
                        <div>
                          <label htmlFor="visit-followup" className="block font-body text-sm font-semibold text-text-secondary mb-1">Follow-up Instructions</label>
                          <textarea
                            id="visit-followup"
                            rows={2}
                            value={visitFollowUp}
                            onChange={(e) => setVisitFollowUp(e.target.value)}
                            placeholder="Return in 2 weeks, blood test before next visit…"
                            className="w-full rounded-lg border border-border bg-white px-3 py-2 font-body text-sm text-text-primary placeholder:text-text-secondary/60 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary resize-y"
                          />
                        </div>
                        <div>
                          <label htmlFor="visit-condition" className="block font-body text-sm font-semibold text-text-secondary mb-1">Condition / Status Update</label>
                          <input
                            id="visit-condition"
                            type="text"
                            value={visitCondition}
                            onChange={(e) => setVisitCondition(e.target.value)}
                            placeholder="e.g. Improving, Stable, Needs further tests"
                            className="w-full rounded-lg border border-border bg-white px-3 py-2 font-body text-sm text-text-primary placeholder:text-text-secondary/60 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary"
                          />
                        </div>

                        {visitClinicalError && (
                          <p className="font-body text-xs text-danger" role="alert">{visitClinicalError}</p>
                        )}

                        {visitSaveError && (
                          <div className="rounded-lg border border-danger/40 bg-danger/10 px-4 py-2">
                            <p className="font-body text-sm text-danger">{visitSaveError}</p>
                          </div>
                        )}

                        <div className="flex items-center gap-3 pt-1">
                          <button
                            onClick={submitVisit}
                            disabled={savingVisit || !visitDate}
                            className="inline-flex items-center gap-2 rounded-lg bg-accent px-4 py-2 font-body text-sm font-semibold text-white hover:bg-accent-hover transition-colors disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                          >
                            {savingVisit ? (
                              <>
                                <svg className="h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
                                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
                                </svg>
                                Saving…
                              </>
                            ) : "Save Visit"}
                          </button>
                          <button
                            onClick={() => { setShowVisitForm(false); resetVisitForm(); }}
                            disabled={savingVisit}
                            className="rounded-lg border border-border bg-white px-4 py-2 font-body text-sm font-semibold text-text-primary hover:bg-bg-light transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    </div>
                  )}

                  {patientVisits.length === 0 && !showVisitForm ? (
                    <p className="font-body text-sm text-text-secondary">No visit records yet.</p>
                  ) : patientVisits.length > 0 ? (
                    <div className="space-y-4">
                      {patientVisits.map((v) => {
                        const linkedBooking = v.booking_id ? patientBookings.find((b) => b.id === v.booking_id) : null;
                        const isSpecialistWalkIn = linkedBooking?.booking_source === "walk_in" && linkedBooking?.booking_type === "specialist";
                        const isSpecialistOnline = linkedBooking?.booking_type === "specialist" && linkedBooking?.booking_source !== "walk_in";
                        return (
                        <div key={v.id} className="rounded-xl border border-border p-4">
                          {/* Compact visit header */}
                          <div className="flex items-start justify-between gap-3 mb-2">
                            <div className="min-w-0 space-y-0.5">
                              {/* Row 1: badge · BS date · AD date */}
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                                {isSpecialistWalkIn ? (
                                  <span className="inline-block rounded border border-orange-200 bg-orange-50 px-1.5 py-0.5 font-body text-[10px] font-semibold text-orange-700">Specialist Walk-in</span>
                                ) : isSpecialistOnline ? (
                                  <span className="inline-block rounded border border-purple-200 bg-purple-50 px-1.5 py-0.5 font-body text-[10px] font-semibold text-purple-700">Specialist</span>
                                ) : v.booking_id ? (
                                  <span className="inline-block rounded border border-primary/30 bg-primary/5 px-1.5 py-0.5 font-body text-[10px] font-semibold text-primary">Linked to booking</span>
                                ) : (
                                  <span className="inline-block rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 font-body text-[10px] font-semibold text-amber-700">Walk-in</span>
                                )}
                                <span className="font-body text-sm font-semibold text-text-primary">{formatBS(v.visit_date_ad)}</span>
                                <span className="font-body text-xs text-text-secondary">&middot; {formatDate(v.visit_date_ad)}</span>
                              </div>
                              {/* Row 2: specialist name */}
                              {linkedBooking?.specialist_name && (
                                <p className="font-body text-sm font-semibold text-purple-700">{linkedBooking.specialist_name}</p>
                              )}
                              {/* Row 3: times · treated by */}
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-body text-xs text-text-secondary">
                                {v.visit_time ? (
                                  <span>Consultation: {formatTime(v.visit_time)}</span>
                                ) : (
                                  <span className="italic">Consultation time: Not recorded</span>
                                )}
                                {linkedBooking && (
                                  <>
                                    <span className="text-text-secondary/40">&middot;</span>
                                    <span>Arrival: {formatTime(linkedBooking.appointment_time)}</span>
                                  </>
                                )}
                                <span className="text-text-secondary/40">&middot;</span>
                                <span>Treated by: {v.doctor_name_snapshot || <span className="italic">Not recorded</span>}</span>
                              </div>
                            </div>
                            {canAccessPatientVisits && (
                              <button
                                onClick={() => openEditVisit(v)}
                                className="flex-shrink-0 rounded-md border border-border bg-white px-2.5 py-1 font-body text-xs font-semibold text-text-secondary hover:text-primary hover:border-primary/40 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                              >
                                Edit
                              </button>
                            )}
                          </div>
                          <dl className="space-y-2 font-body text-sm">
                            {v.chief_complaint && (
                              <div>
                                <dt className="font-semibold text-text-secondary">Main Problem / Reason for Visit</dt>
                                <dd className="text-text-primary mt-0.5">{v.chief_complaint}</dd>
                              </div>
                            )}
                            {v.visit_notes && (
                              <div>
                                <dt className="font-semibold text-text-secondary">Visit Notes</dt>
                                <dd className="text-text-primary mt-0.5 whitespace-pre-wrap">{v.visit_notes}</dd>
                              </div>
                            )}
                            {v.prescribed_medicines && (
                              <div>
                                <dt className="font-semibold text-text-secondary">Prescribed Medicines</dt>
                                <dd className="text-text-primary mt-0.5 whitespace-pre-wrap">{v.prescribed_medicines}</dd>
                              </div>
                            )}
                            {v.follow_up_instructions && (
                              <div>
                                <dt className="font-semibold text-text-secondary">Follow-up Instructions</dt>
                                <dd className="text-text-primary mt-0.5 whitespace-pre-wrap">{v.follow_up_instructions}</dd>
                              </div>
                            )}
                            {v.condition_summary && (
                              <div>
                                <dt className="font-semibold text-text-secondary">Condition Summary</dt>
                                <dd className="text-text-primary mt-0.5 whitespace-pre-wrap">{v.condition_summary}</dd>
                              </div>
                            )}
                            {!v.chief_complaint && !v.visit_notes && !v.prescribed_medicines && !v.follow_up_instructions && !v.condition_summary && (
                              <p className="text-text-secondary italic">No notes recorded for this visit.</p>
                            )}
                          </dl>
                          {v.updated_at && v.updated_at !== v.created_at && (
                            <p className="mt-2 font-body text-xs text-text-secondary/70">
                              Last updated: {new Date(v.updated_at).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}
                            </p>
                          )}
                        </div>
                        );
                      })}
                    </div>
                  ) : null}
                </div>

                {/* ===== Danger Zone — owner only ===== */}
                {hasRole("owner") && (
                  <div className="rounded-2xl border border-red-200 bg-red-50 p-6 shadow-sm">
                    <h2 className="font-heading text-base font-bold text-red-800 mb-1">Danger Zone</h2>
                    <p className="font-body text-xs text-red-700 mb-4">Destructive actions — visible to owner only. These cannot be undone.</p>
                    <button
                      onClick={handleDeletePatientOpen}
                      className="inline-flex items-center gap-2 rounded-lg border border-red-400 bg-white px-4 py-2 font-body text-sm font-semibold text-red-700 hover:bg-red-100 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
                    >
                      <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M14.74 9l-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 01-2.244 2.077H8.084a2.25 2.25 0 01-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 00-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 013.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 00-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 00-7.5 0" />
                      </svg>
                      Delete Patient
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ===== Edit Visit Modal ===== */}
      {editingVisit && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={() => !savingEdit && setEditingVisit(null)}
          role="dialog"
          aria-modal="true"
          aria-label="Edit visit"
        >
          <div
            className="w-full max-w-lg rounded-2xl border border-border bg-white p-6 shadow-xl max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-heading text-lg font-bold text-text-primary">Edit Visit</h2>
              <button
                onClick={() => setEditingVisit(null)}
                disabled={savingEdit}
                aria-label="Close"
                className="rounded-lg p-1 text-text-secondary hover:bg-bg-light transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-50"
              >
                <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="edit-visit-date" className="block font-body text-sm font-semibold text-text-secondary mb-1">Visit Date <span className="text-danger">*</span></label>
                  <input id="edit-visit-date" type="date" value={editDate} onChange={(e) => setEditDate(e.target.value)} disabled={savingEdit} className="w-full rounded-lg border border-border bg-white px-3 py-2 font-body text-sm text-text-primary focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary disabled:opacity-50" />
                </div>
                <div>
                  <label htmlFor="edit-visit-time" className="block font-body text-sm font-semibold text-text-secondary mb-1">Visit Time</label>
                  <input id="edit-visit-time" type="time" value={editTime} onChange={(e) => setEditTime(e.target.value)} disabled={savingEdit} className="w-full rounded-lg border border-border bg-white px-3 py-2 font-body text-sm text-text-primary focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary disabled:opacity-50" />
                  {editIsExistingNullTime && !editTime && (
                    <p className="mt-0.5 font-body text-xs text-text-secondary">Consultation time was not recorded. Set if known.</p>
                  )}
                </div>
              </div>
              <div>
                <label htmlFor="edit-visit-complaint" className="block font-body text-sm font-semibold text-text-secondary mb-1">Problem / Reason</label>
                <input id="edit-visit-complaint" type="text" value={editComplaint} onChange={(e) => setEditComplaint(e.target.value)} disabled={savingEdit} className="w-full rounded-lg border border-border bg-white px-3 py-2 font-body text-sm text-text-primary focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary disabled:opacity-50" />
              </div>
              <div>
                <label htmlFor="edit-visit-notes" className="block font-body text-sm font-semibold text-text-secondary mb-1">Doctor Notes</label>
                <textarea id="edit-visit-notes" rows={3} value={editNotes} onChange={(e) => setEditNotes(e.target.value)} disabled={savingEdit} className="w-full rounded-lg border border-border bg-white px-3 py-2 font-body text-sm text-text-primary focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary resize-y disabled:opacity-50" />
              </div>
              <div>
                <label htmlFor="edit-visit-medicines" className="block font-body text-sm font-semibold text-text-secondary mb-1">Prescribed Medicines</label>
                <textarea id="edit-visit-medicines" rows={2} value={editMedicines} onChange={(e) => setEditMedicines(e.target.value)} disabled={savingEdit} className="w-full rounded-lg border border-border bg-white px-3 py-2 font-body text-sm text-text-primary focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary resize-y disabled:opacity-50" />
              </div>
              <div>
                <label htmlFor="edit-visit-followup" className="block font-body text-sm font-semibold text-text-secondary mb-1">Follow-up Instructions</label>
                <textarea id="edit-visit-followup" rows={2} value={editFollowUp} onChange={(e) => setEditFollowUp(e.target.value)} disabled={savingEdit} className="w-full rounded-lg border border-border bg-white px-3 py-2 font-body text-sm text-text-primary focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary resize-y disabled:opacity-50" />
              </div>
              <div>
                <label htmlFor="edit-visit-condition" className="block font-body text-sm font-semibold text-text-secondary mb-1">Condition / Status</label>
                <input id="edit-visit-condition" type="text" value={editCondition} onChange={(e) => setEditCondition(e.target.value)} disabled={savingEdit} className="w-full rounded-lg border border-border bg-white px-3 py-2 font-body text-sm text-text-primary focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary disabled:opacity-50" />
              </div>
            </div>
            {editError && (
              <div className="mt-4 rounded-lg border border-danger/40 bg-danger/10 px-4 py-3">
                <p className="font-body text-sm text-danger">{editError}</p>
              </div>
            )}
            <div className="mt-6 flex gap-2">
              <button
                onClick={submitEditVisit}
                disabled={savingEdit || !editDate}
                className="inline-flex items-center gap-2 rounded-lg bg-accent px-4 py-2 font-body text-sm font-semibold text-white hover:bg-accent-hover transition-colors disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                {savingEdit ? "Saving…" : "Save Changes"}
              </button>
              <button
                onClick={() => setEditingVisit(null)}
                disabled={savingEdit}
                className="rounded-lg border border-border bg-white px-4 py-2 font-body text-sm font-semibold text-text-primary hover:bg-bg-light transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===== Checkup from Booking Modal ===== */}
      {checkupBookingId && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={() => !savingCheckup && !checkupSuccess && setCheckupBookingId(null)}
          role="dialog"
          aria-modal="true"
          aria-label="Patient checkup"
        >
          <div
            className="w-full max-w-lg rounded-2xl border border-border bg-white p-6 shadow-xl max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-heading text-lg font-bold text-text-primary">
                {checkupHasVisit ? "Continue Checkup" : "Start Checkup"}
              </h2>
              <button
                onClick={() => setCheckupBookingId(null)}
                disabled={savingCheckup}
                aria-label="Close"
                className="rounded-lg p-1 text-text-secondary hover:bg-bg-light transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-50"
              >
                <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            {checkupSuccess ? (
              <div className="py-6 text-center">
                <svg className="mx-auto h-12 w-12 text-green-500" fill="none" stroke="currentColor" strokeWidth={1.5} viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                <p className="mt-3 font-body text-base font-semibold text-text-primary">{checkupSuccess}</p>
                <button onClick={() => setCheckupBookingId(null)} className="mt-5 rounded-lg border border-border bg-white px-5 py-2 font-body text-sm font-semibold text-text-primary hover:bg-bg-light transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">Close</button>
              </div>
            ) : (
              <>
                {confirmBlankOverwrite ? (
                  <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 space-y-3">
                    <p className="font-body text-sm font-semibold text-amber-800">Clear all clinical fields?</p>
                    <p className="font-body text-xs text-amber-700">This visit previously had clinical notes. All content will be erased. This cannot be undone.</p>
                    <div className="flex gap-2">
                      <button
                        onClick={() => submitCheckupFromBooking(false)}
                        disabled={savingCheckup}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-4 py-2 font-body text-sm font-semibold text-white hover:bg-amber-700 transition-colors disabled:opacity-50"
                      >
                        {savingCheckup ? "Saving…" : "Yes, clear and save"}
                      </button>
                      <button
                        onClick={() => setConfirmBlankOverwrite(false)}
                        disabled={savingCheckup}
                        className="rounded-lg border border-border bg-white px-4 py-2 font-body text-sm font-semibold text-text-primary hover:bg-bg-light transition-colors disabled:opacity-50"
                      >
                        Keep my edits
                      </button>
                    </div>
                  </div>
                ) : (
                <><div className="space-y-4">
                  {!checkupIsExistingVisit && (
                    <p className="font-body text-xs text-text-secondary">Enter at least one clinical detail.</p>
                  )}
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="bk-checkup-date" className="block font-body text-sm font-semibold text-text-secondary mb-1">Visit Date <span className="text-danger">*</span></label>
                      <input id="bk-checkup-date" type="date" value={checkupDate} onChange={(e) => setCheckupDate(e.target.value)} disabled={savingCheckup} className="w-full rounded-lg border border-border bg-white px-3 py-2 font-body text-sm text-text-primary focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary disabled:opacity-50" />
                    </div>
                    <div>
                      <label htmlFor="bk-checkup-time" className="block font-body text-sm font-semibold text-text-secondary mb-1">Visit Time</label>
                      <input id="bk-checkup-time" type="time" value={checkupTime} onChange={(e) => setCheckupTime(e.target.value)} disabled={savingCheckup} className="w-full rounded-lg border border-border bg-white px-3 py-2 font-body text-sm text-text-primary focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary disabled:opacity-50" />
                      {checkupIsExistingVisit && !checkupTime ? (
                        <p className="mt-0.5 font-body text-xs text-text-secondary">Consultation time was not recorded. Set if known.</p>
                      ) : !checkupIsExistingVisit ? (
                        <p className="mt-0.5 font-body text-xs text-text-secondary">Defaults to now. Adjust if needed.</p>
                      ) : null}
                    </div>
                  </div>
                  <div className="rounded-lg border border-border bg-bg-light px-3 py-2.5">
                    <p className="font-body text-xs font-semibold text-text-secondary">Reason provided at booking</p>
                    <p className="mt-0.5 font-body text-sm text-text-primary">{checkupBookingReason || "Not recorded."}</p>
                  </div>
                  <div>
                    <label htmlFor="bk-checkup-complaint" className="block font-body text-sm font-semibold text-text-secondary mb-1">Clinical Problem / Chief Complaint</label>
                    <input id="bk-checkup-complaint" type="text" value={checkupComplaint} onChange={(e) => setCheckupComplaint(e.target.value)} disabled={savingCheckup} className="w-full rounded-lg border border-border bg-white px-3 py-2 font-body text-sm text-text-primary focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary disabled:opacity-50" />
                    {!checkupIsExistingVisit && (
                      <p className="mt-0.5 font-body text-xs text-text-secondary">Prefilled from the booking reason. Edit if the clinical assessment differs.</p>
                    )}
                  </div>
                  <div>
                    <label htmlFor="bk-checkup-notes" className="block font-body text-sm font-semibold text-text-secondary mb-1">Doctor Notes</label>
                    <textarea id="bk-checkup-notes" rows={3} value={checkupNotes} onChange={(e) => setCheckupNotes(e.target.value)} disabled={savingCheckup} placeholder="Examination findings, diagnosis…" className="w-full rounded-lg border border-border bg-white px-3 py-2 font-body text-sm text-text-primary placeholder:text-text-secondary/60 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary resize-y disabled:opacity-50" />
                  </div>
                  <div>
                    <label htmlFor="bk-checkup-medicines" className="block font-body text-sm font-semibold text-text-secondary mb-1">Prescribed Medicines</label>
                    <textarea id="bk-checkup-medicines" rows={2} value={checkupMedicines} onChange={(e) => setCheckupMedicines(e.target.value)} disabled={savingCheckup} placeholder="Medicine name, dosage, duration…" className="w-full rounded-lg border border-border bg-white px-3 py-2 font-body text-sm text-text-primary placeholder:text-text-secondary/60 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary resize-y disabled:opacity-50" />
                  </div>
                  <div>
                    <label htmlFor="bk-checkup-followup" className="block font-body text-sm font-semibold text-text-secondary mb-1">Follow-up Instructions</label>
                    <textarea id="bk-checkup-followup" rows={2} value={checkupFollowUp} onChange={(e) => setCheckupFollowUp(e.target.value)} disabled={savingCheckup} placeholder="Return in 2 weeks…" className="w-full rounded-lg border border-border bg-white px-3 py-2 font-body text-sm text-text-primary placeholder:text-text-secondary/60 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary resize-y disabled:opacity-50" />
                  </div>
                  <div>
                    <label htmlFor="bk-checkup-condition" className="block font-body text-sm font-semibold text-text-secondary mb-1">Condition / Status</label>
                    <input id="bk-checkup-condition" type="text" value={checkupCondition} onChange={(e) => setCheckupCondition(e.target.value)} disabled={savingCheckup} placeholder="e.g. Improving, Stable" className="w-full rounded-lg border border-border bg-white px-3 py-2 font-body text-sm text-text-primary placeholder:text-text-secondary/60 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary disabled:opacity-50" />
                  </div>
                </div>
                {checkupClinicalError && (
                  <p className="mt-3 font-body text-xs text-danger" role="alert">{checkupClinicalError}</p>
                )}
                {checkupError && (
                  <div className="mt-4 rounded-lg border border-danger/40 bg-danger/10 px-4 py-3">
                    <p className="font-body text-sm text-danger">{checkupError}</p>
                  </div>
                )}
                <div className="mt-6 flex flex-wrap gap-2">
                  <button
                    onClick={() => submitCheckupFromBooking(false)}
                    disabled={savingCheckup || !checkupDate}
                    className="inline-flex items-center gap-2 rounded-lg border border-primary bg-white px-4 py-2 font-body text-sm font-semibold text-primary hover:bg-primary/5 transition-colors disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    {savingCheckup ? "Saving…" : "Save Visit"}
                  </button>
                  <button
                    onClick={() => submitCheckupFromBooking(true)}
                    disabled={savingCheckup || !checkupDate}
                    className="inline-flex items-center gap-2 rounded-lg bg-accent px-4 py-2 font-body text-sm font-semibold text-white hover:bg-accent-hover transition-colors disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  >
                    {savingCheckup ? "Saving…" : "Save Visit & Complete"}
                  </button>
                  <button
                    onClick={() => setCheckupBookingId(null)}
                    disabled={savingCheckup}
                    className="rounded-lg border border-border bg-white px-4 py-2 font-body text-sm font-semibold text-text-primary hover:bg-bg-light transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    Cancel
                  </button>
                </div>
                </>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* ===== Edit Profile Modal ===== */}
      {showEditProfile && selectedPatient && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={() => !savingProfile && setShowEditProfile(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Edit patient profile"
        >
          <div
            className="w-full max-w-lg rounded-2xl border border-border bg-white p-6 shadow-xl max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-heading text-lg font-bold text-text-primary">Edit Patient Profile</h2>
              <button onClick={() => setShowEditProfile(false)} disabled={savingProfile} aria-label="Close" className="rounded-lg p-1 text-text-secondary hover:bg-bg-light transition-colors disabled:opacity-50">
                <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
              </button>
            </div>
            <div className="space-y-4">
              <div>
                <label htmlFor="ep-name" className="block font-body text-sm font-semibold text-text-secondary mb-1">Name <span className="text-danger">*</span></label>
                <input id="ep-name" type="text" value={epName} onChange={(e) => setEpName(e.target.value)} disabled={savingProfile} className="w-full rounded-lg border border-border bg-white px-3 py-2 font-body text-sm text-text-primary focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary disabled:opacity-50" />
              </div>
              <div>
                <label htmlFor="ep-phone" className="block font-body text-sm font-semibold text-text-secondary mb-1">Phone <span className="text-danger">*</span></label>
                <input id="ep-phone" type="text" value={epPhone} onChange={(e) => setEpPhone(e.target.value)} disabled={savingProfile} className="w-full rounded-lg border border-border bg-white px-3 py-2 font-body text-sm text-text-primary focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary disabled:opacity-50" />
              </div>
              <div>
                <label htmlFor="ep-email" className="block font-body text-sm font-semibold text-text-secondary mb-1">Email</label>
                <input id="ep-email" type="email" value={epEmail} onChange={(e) => setEpEmail(e.target.value)} disabled={savingProfile} placeholder="Optional" className="w-full rounded-lg border border-border bg-white px-3 py-2 font-body text-sm text-text-primary placeholder:text-text-secondary/60 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary disabled:opacity-50" />
              </div>
              <div>
                <label htmlFor="ep-dob" className="block font-body text-sm font-semibold text-text-secondary mb-1">Date of Birth</label>
                <input id="ep-dob" type="date" value={epDob} onChange={(e) => setEpDob(e.target.value)} disabled={savingProfile} className="w-full rounded-lg border border-border bg-white px-3 py-2 font-body text-sm text-text-primary focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary disabled:opacity-50" />
              </div>
              <div>
                <label htmlFor="ep-notes" className="block font-body text-sm font-semibold text-text-secondary mb-1">General Patient Notes</label>
                <textarea id="ep-notes" rows={2} value={epNotes} onChange={(e) => setEpNotes(e.target.value)} disabled={savingProfile} placeholder="General medical notes about this patient" className="w-full rounded-lg border border-border bg-white px-3 py-2 font-body text-sm text-text-primary placeholder:text-text-secondary/60 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary resize-y disabled:opacity-50" />
              </div>
              <div>
                <label htmlFor="ep-identity-notes" className="block font-body text-sm font-semibold text-text-secondary mb-1">Identity / Contact Notes</label>
                <textarea id="ep-identity-notes" rows={2} value={epIdentityNotes} onChange={(e) => setEpIdentityNotes(e.target.value)} disabled={savingProfile} placeholder="e.g. Uses son's phone number" className="w-full rounded-lg border border-border bg-white px-3 py-2 font-body text-sm text-text-primary placeholder:text-text-secondary/60 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary resize-y disabled:opacity-50" />
              </div>
            </div>
            {profileError && (
              <div className="mt-4 rounded-lg border border-danger/40 bg-danger/10 px-4 py-3">
                <p className="font-body text-sm text-danger">{profileError}</p>
              </div>
            )}
            <div className="mt-6 flex gap-2">
              <button onClick={submitEditProfile} disabled={savingProfile || !epName.trim() || !epPhone.trim()} className="inline-flex items-center gap-2 rounded-lg bg-accent px-4 py-2 font-body text-sm font-semibold text-white hover:bg-accent-hover transition-colors disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
                {savingProfile ? "Saving…" : "Save Changes"}
              </button>
              <button onClick={() => setShowEditProfile(false)} disabled={savingProfile} className="rounded-lg border border-border bg-white px-4 py-2 font-body text-sm font-semibold text-text-primary hover:bg-bg-light transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===== Merge Confirmation Modal ===== */}
      {mergeTarget && selectedPatient && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={() => !mergingPatient && setMergeTarget(null)}
          role="dialog"
          aria-modal="true"
          aria-label="Confirm merge"
        >
          <div
            className="w-full max-w-md rounded-2xl border border-red-300 bg-white p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3 mb-4">
              <div className="flex-shrink-0 rounded-full bg-red-100 p-2">
                <svg className="h-5 w-5 text-red-600" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z" />
                </svg>
              </div>
              <h2 className="font-heading text-lg font-bold text-text-primary">Confirm Patient Merge</h2>
            </div>
            <div className="space-y-3 font-body text-sm text-text-primary">
              <p>This will merge <strong>{mergeTarget.name}</strong> ({mergeTarget.phone}) into <strong>{selectedPatient.name}</strong> ({selectedPatient.phone}).</p>
              <div className="rounded-lg border border-amber-300 bg-amber-50 p-3">
                <p className="font-semibold text-amber-800 mb-1">What will happen:</p>
                <ul className="list-disc list-inside text-amber-700 space-y-1 text-xs">
                  <li>All bookings from <strong>{mergeTarget.name}</strong> will be moved to <strong>{selectedPatient.name}</strong></li>
                  <li>All visit records from <strong>{mergeTarget.name}</strong> will be moved to <strong>{selectedPatient.name}</strong></li>
                  <li>The duplicate patient record (<strong>{mergeTarget.name}</strong>) will be deleted</li>
                  <li>No medical history will be lost</li>
                </ul>
              </div>
              <p className="text-red-600 font-semibold">This action cannot be undone.</p>
            </div>
            {mergeError && (
              <div className="mt-3 rounded-lg border border-danger/40 bg-danger/10 px-4 py-3">
                <p className="font-body text-sm text-danger">{mergeError}</p>
              </div>
            )}
            <div className="mt-6 flex gap-2">
              <button
                onClick={confirmMerge}
                disabled={mergingPatient}
                className="inline-flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2 font-body text-sm font-semibold text-white hover:bg-red-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
              >
                {mergingPatient ? "Merging…" : "Yes, Merge Patients"}
              </button>
              <button
                onClick={() => setMergeTarget(null)}
                disabled={mergingPatient}
                className="rounded-lg border border-border bg-white px-4 py-2 font-body text-sm font-semibold text-text-primary hover:bg-bg-light transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===== Link Booking Modal ===== */}
      {linkingBookingId && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={() => !linkingInProgress && setLinkingBookingId(null)}
          role="dialog"
          aria-modal="true"
          aria-label="Link booking to patient"
        >
          <div
            className="w-full max-w-md rounded-2xl border border-border bg-white p-6 shadow-xl max-h-[80vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-heading text-lg font-bold text-text-primary">Link Booking to Patient</h2>
              <button onClick={() => setLinkingBookingId(null)} disabled={linkingInProgress} aria-label="Close" className="rounded-lg p-1 text-text-secondary hover:bg-bg-light transition-colors disabled:opacity-50">
                <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
              </button>
            </div>
            <div className="mb-4">
              <label htmlFor="link-search" className="block font-body text-sm font-semibold text-text-secondary mb-1">Search Patient</label>
              <input
                id="link-search"
                type="text"
                value={linkPatientSearch}
                onChange={(e) => { setLinkPatientSearch(e.target.value); searchForLink(e.target.value); }}
                disabled={linkingInProgress}
                placeholder="Name, phone, or email…"
                className="w-full rounded-lg border border-border bg-white px-3 py-2 font-body text-sm text-text-primary placeholder:text-text-secondary/60 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary disabled:opacity-50"
              />
            </div>
            {linkError && (
              <div className="mb-3 rounded-lg border border-danger/40 bg-danger/10 px-4 py-3">
                <p className="font-body text-sm text-danger">{linkError}</p>
              </div>
            )}
            {linkSearchResults.length > 0 && (
              <div className="space-y-2 max-h-60 overflow-y-auto">
                {linkSearchResults.map((p) => (
                  <div key={p.id} className="flex items-center justify-between gap-3 rounded-xl border border-border bg-bg-light p-3">
                    <div className="min-w-0 flex-1">
                      <p className="font-body text-sm font-semibold text-text-primary">{p.name}</p>
                      <p className="font-body text-xs text-text-secondary">{p.phone}{p.email ? ` · ${p.email}` : ""}</p>
                    </div>
                    <button
                      onClick={() => linkBookingToPatient(p.id)}
                      disabled={linkingInProgress}
                      className="flex-shrink-0 rounded-lg bg-primary px-3 py-1.5 font-body text-xs font-semibold text-white hover:bg-primary/90 transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    >
                      {linkingInProgress ? "Linking…" : "Link"}
                    </button>
                  </div>
                ))}
              </div>
            )}
            {linkPatientSearch.trim() && linkSearchResults.length === 0 && (
              <p className="font-body text-sm text-text-secondary">No patients found.</p>
            )}
          </div>
        </div>
      )}

      {/* ===== View Booking Modal (inside patient record) ===== */}
      {viewBooking && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={() => !viewBookingUpdating && setViewBooking(null)}
          role="dialog"
          aria-modal="true"
          aria-label="View booking"
        >
          <div
            className="w-full max-w-md rounded-2xl border border-border bg-white p-6 shadow-xl max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-heading text-lg font-bold text-text-primary">Booking Details</h2>
              <button onClick={() => setViewBooking(null)} disabled={viewBookingUpdating} aria-label="Close" className="rounded-lg p-1 text-text-secondary hover:bg-bg-light transition-colors disabled:opacity-50">
                <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
              </button>
            </div>

            {viewBooking.booking_type === "specialist" && viewBooking.specialist_name && (
              <div className="mb-3 rounded-lg border border-purple-200 bg-purple-50/50 px-3 py-2">
                <div className="flex items-center gap-2">
                  <span className="font-body text-xs font-semibold uppercase tracking-wide text-purple-800">Specialist Booking</span>
                  {viewBooking.booking_source === "walk_in" && (
                    <span className="inline-block rounded-full border border-orange-200 bg-orange-50 px-2 py-0.5 text-[10px] font-semibold text-orange-700">Walk-in</span>
                  )}
                </div>
                <p className="font-body text-sm font-semibold text-text-primary mt-0.5">{viewBooking.specialist_name}</p>
              </div>
            )}

            {viewBooking.booking_type === "counselling" && (
              <div className="mb-3 rounded-lg border border-teal-200 bg-teal-50/50 px-3 py-2 space-y-1">
                <p className="font-body text-xs font-semibold uppercase tracking-wide text-teal-800">Private Counselling Details</p>
                {viewBooking.consultation_mode && (
                  <p className="font-body text-sm text-text-primary">Mode: {viewBooking.consultation_mode === "phone" ? "Phone Call" : viewBooking.consultation_mode === "video" ? "Video Call" : "In-Person"}</p>
                )}
                {viewBooking.privacy_preference && (
                  <p className="font-body text-sm text-text-primary">Privacy: {viewBooking.privacy_preference === "private" ? "Private" : "Normal"}</p>
                )}
                {viewBooking.payment_preference && (
                  <p className="font-body text-sm text-text-primary">Payment: {viewBooking.payment_preference === "pay_now" ? "Pay Now" : viewBooking.payment_preference === "pay_later" ? "Pay Later" : "Pay on Visit"}</p>
                )}
                {viewBooking.payment_status && (
                  <p className="font-body text-sm text-text-primary capitalize">Status: {viewBooking.payment_status}</p>
                )}
                {viewBooking.counselling_reason ? (
                  <p className="font-body text-sm text-text-primary">Brief Concern: {viewBooking.counselling_reason}</p>
                ) : (
                  <p className="font-body text-sm text-text-secondary">Brief Concern: —</p>
                )}
              </div>
            )}

            <dl className="space-y-2 font-body text-sm mb-4">
              <div className="flex gap-3"><dt className="w-24 flex-shrink-0 font-semibold text-text-secondary">Patient</dt><dd className="text-text-primary">{viewBooking.patient_name}</dd></div>
              <div className="flex gap-3"><dt className="w-24 flex-shrink-0 font-semibold text-text-secondary">Phone</dt><dd className="text-text-primary">{viewBooking.patient_phone}</dd></div>
              <div className="flex gap-3"><dt className="w-24 flex-shrink-0 font-semibold text-text-secondary">Problem</dt><dd className="text-text-primary">{viewBooking.problem}</dd></div>
              <div className="flex gap-3"><dt className="w-24 flex-shrink-0 font-semibold text-text-secondary">Date</dt><dd className="text-text-primary">{formatBS(viewBooking.appointment_date_ad)} <span className="text-text-secondary text-xs">({formatDate(viewBooking.appointment_date_ad)})</span></dd></div>
              <div className="flex gap-3"><dt className="w-24 flex-shrink-0 font-semibold text-text-secondary">Time</dt><dd className="text-text-primary">{formatTime(viewBooking.appointment_time)}</dd></div>
              <div className="flex gap-3"><dt className="w-24 flex-shrink-0 font-semibold text-text-secondary">Status</dt><dd><span className={`inline-block rounded-full border px-2.5 py-0.5 text-xs font-semibold capitalize ${STATUS_STYLES[viewBooking.status] || ""}`}>{viewBooking.status}</span></dd></div>
              {viewBooking.status === "cancelled" && viewBooking.cancellation_reason && (
                <div className="flex gap-3"><dt className="w-24 flex-shrink-0 font-semibold text-text-secondary">Reason</dt><dd className="text-red-700">{viewBooking.cancellation_reason}</dd></div>
              )}
              {viewBooking.status === "cancelled" && viewBooking.cancelled_at && (
                <div className="flex gap-3"><dt className="w-24 flex-shrink-0 font-semibold text-text-secondary">Cancelled</dt><dd className="text-text-primary">{new Date(viewBooking.cancelled_at).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}</dd></div>
              )}
            </dl>

            {/* Payment Section */}
            <div className="mb-4 rounded-lg border border-border bg-bg-light p-3 space-y-3">
              <p className="font-body text-xs font-semibold uppercase tracking-wider text-text-secondary">Payment</p>
              {viewBooking.booking_reference && (
                <div className="flex gap-3 text-sm">
                  <span className="font-semibold text-text-secondary w-24 flex-shrink-0">Reference</span>
                  <span className="font-mono text-xs text-text-primary bg-white border border-border rounded px-2 py-0.5">{viewBooking.booking_reference}</span>
                </div>
              )}
              <div className="flex items-center gap-3 text-sm">
                <span className="font-semibold text-text-secondary w-24 flex-shrink-0">Status</span>
                <select
                  value={viewBooking.payment_status ?? "unpaid"}
                  onChange={(e) => updatePayment(viewBooking.id, { payment_status: e.target.value })}
                  disabled={paymentSaving}
                  className="rounded-lg border border-border bg-white px-3 py-1.5 font-body text-sm text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-60"
                >
                  <option value="unpaid">Unpaid</option>
                  <option value="pending">Pending</option>
                  <option value="paid">Paid</option>
                  <option value="failed">Failed</option>
                  <option value="refunded">Refunded</option>
                </select>
              </div>
              {!paymentEditOpen && (
                <button
                  onClick={() => {
                    setPaymentAmtInput(viewBooking.paid_amount != null ? String(viewBooking.paid_amount) : "");
                    setPaymentRefInput(viewBooking.payment_reference ?? "");
                    setPaymentNoteInput(viewBooking.payment_note ?? "");
                    setPaymentEditOpen(true);
                  }}
                  className="font-body text-xs text-primary hover:underline"
                >
                  {viewBooking.paid_amount || viewBooking.payment_reference || viewBooking.payment_note ? "Edit payment details" : "+ Add payment details"}
                </button>
              )}
              {paymentEditOpen && (
                <div className="space-y-2">
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="Paid amount (NPR)"
                    value={paymentAmtInput}
                    onChange={(e) => setPaymentAmtInput(e.target.value)}
                    className="w-full rounded-lg border border-border bg-white px-3 py-1.5 font-body text-sm text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  />
                  <input
                    type="text"
                    placeholder="Payment / transaction reference"
                    value={paymentRefInput}
                    onChange={(e) => setPaymentRefInput(e.target.value)}
                    className="w-full rounded-lg border border-border bg-white px-3 py-1.5 font-body text-sm text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  />
                  <textarea
                    placeholder="Payment note (optional)"
                    value={paymentNoteInput}
                    onChange={(e) => setPaymentNoteInput(e.target.value)}
                    rows={2}
                    className="w-full rounded-lg border border-border bg-white px-3 py-1.5 font-body text-sm text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary resize-none"
                  />
                  <div className="flex gap-2">
                    <button
                      onClick={async () => {
                        await updatePayment(viewBooking.id, {
                          paid_amount: paymentAmtInput.trim() ? parseFloat(paymentAmtInput) : null,
                          payment_reference: paymentRefInput.trim() || null,
                          payment_note: paymentNoteInput.trim() || null,
                        });
                        setPaymentEditOpen(false);
                      }}
                      disabled={paymentSaving}
                      className="rounded-lg bg-primary px-4 py-1.5 font-body text-xs font-semibold text-white hover:bg-primary/90 transition-colors disabled:opacity-60"
                    >
                      {paymentSaving ? "Saving…" : "Save Details"}
                    </button>
                    <button
                      onClick={() => setPaymentEditOpen(false)}
                      className="rounded-lg border border-border bg-white px-4 py-1.5 font-body text-xs font-semibold text-text-primary hover:bg-bg-light transition-colors"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
              {viewBooking.paid_amount != null && !paymentEditOpen && (
                <div className="flex gap-3 text-sm"><span className="font-semibold text-text-secondary w-24 flex-shrink-0">Paid Amt.</span><span className="text-text-primary">NPR {viewBooking.paid_amount}</span></div>
              )}
              {viewBooking.payment_reference && !paymentEditOpen && (
                <div className="flex gap-3 text-sm"><span className="font-semibold text-text-secondary w-24 flex-shrink-0">Txn. Ref.</span><span className="text-text-primary">{viewBooking.payment_reference}</span></div>
              )}
              {viewBooking.payment_note && !paymentEditOpen && (
                <div className="flex gap-3 text-sm"><span className="font-semibold text-text-secondary w-24 flex-shrink-0">Note</span><span className="text-text-primary">{viewBooking.payment_note}</span></div>
              )}
              {viewBooking.paid_at && (
                <div className="flex gap-3 text-sm"><span className="font-semibold text-text-secondary w-24 flex-shrink-0">Paid At</span><span className="text-text-primary">{new Date(viewBooking.paid_at).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}</span></div>
              )}
              {paymentError && <p className="font-body text-xs text-danger">{paymentError}</p>}
            </div>

            {viewBookingError && (
              <div className="mb-4 rounded-lg border border-danger/40 bg-danger/10 px-4 py-3">
                <p className="font-body text-sm text-danger">{viewBookingError}</p>
              </div>
            )}

            {/* Status-specific actions — no View Patient Record since we are inside the record */}
            <div className="border-t border-border pt-4">
              <p className="font-body text-xs font-semibold uppercase tracking-wider text-text-secondary mb-3">Actions</p>
              <div className="flex flex-wrap gap-2">
                {/* Pending: Confirm, Cancel, Reschedule */}
                {viewBooking.status === "pending" && (
                  <>
                    <button
                      onClick={() => updateBookingStatusFromModal(viewBooking.id, "confirmed")}
                      disabled={viewBookingUpdating}
                      className="rounded-lg bg-green-50 border border-green-300 px-4 py-2 font-body text-sm font-semibold text-green-700 hover:bg-green-100 transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-500"
                    >
                      Confirm
                    </button>
                    <button
                      onClick={() => openCancelBooking(viewBooking)}
                      disabled={viewBookingUpdating}
                      className="rounded-lg bg-red-50 border border-red-300 px-4 py-2 font-body text-sm font-semibold text-red-700 hover:bg-red-100 transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
                    >
                      Cancel Booking
                    </button>
                  </>
                )}

                {/* Confirmed: Reschedule, Cancel */}
                {viewBooking.status === "confirmed" && (
                  <>
                    <button
                      onClick={() => openCancelBooking(viewBooking)}
                      disabled={viewBookingUpdating}
                      className="rounded-lg bg-red-50 border border-red-300 px-4 py-2 font-body text-sm font-semibold text-red-700 hover:bg-red-100 transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
                    >
                      Cancel Booking
                    </button>
                  </>
                )}

                {/* Completed: View/Edit Visit (only with patient_visits for linked specialists) */}
                {canAccessPatientVisits && viewBooking.status === "completed" && patientVisits.some((v) => v.booking_id === viewBooking.id) && (
                  <button
                    onClick={() => {
                      const visit = patientVisits.find((v) => v.booking_id === viewBooking.id);
                      if (visit) { openEditVisit(visit); setViewBooking(null); }
                    }}
                    className="rounded-lg bg-blue-50 border border-blue-300 px-4 py-2 font-body text-sm font-semibold text-blue-700 hover:bg-blue-100 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                  >
                    View/Edit Visit
                  </button>
                )}

                {/* Cancelled: Restore, and Reschedule only after restore fails */}
                {viewBooking.status === "cancelled" && (
                  <>
                    <button
                      onClick={() => updateBookingStatusFromModal(viewBooking.id, "pending")}
                      disabled={viewBookingUpdating}
                      className="rounded-lg bg-amber-50 border border-amber-300 px-4 py-2 font-body text-sm font-semibold text-amber-700 hover:bg-amber-100 transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
                    >
                      Restore
                    </button>
                    {restoreFailedIds.has(viewBooking.id) && (
                      <p className="font-body text-xs text-text-secondary self-center">Slot unavailable. Use Dashboard to reschedule.</p>
                    )}
                  </>
                )}

                <button
                  onClick={() => setViewBooking(null)}
                  className="rounded-lg border border-border bg-white px-4 py-2 font-body text-sm font-semibold text-text-primary hover:bg-bg-light transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ===== Cancel Booking with Reason Modal ===== */}
      {cancelBooking && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={() => !cancellingBooking && setCancelBooking(null)}
          role="dialog"
          aria-modal="true"
          aria-label="Cancel booking"
        >
          <div
            className="w-full max-w-md rounded-2xl border border-red-300 bg-white p-6 shadow-xl max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3 mb-4">
              <div className="flex-shrink-0 rounded-full bg-red-100 p-2">
                <svg className="h-5 w-5 text-red-600" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </div>
              <h2 className="font-heading text-lg font-bold text-text-primary">Cancel Booking</h2>
            </div>

            <div className="font-body text-sm space-y-1 mb-5">
              <p><span className="font-semibold text-text-secondary">Patient:</span> <span className="text-text-primary">{cancelBooking.patient_name}</span></p>
              <p><span className="font-semibold text-text-secondary">Date:</span> <span className="text-text-primary">{formatDate(cancelBooking.appointment_date_ad)} at {formatTime(cancelBooking.appointment_time)}</span></p>
            </div>

            <div className="space-y-3">
              <label className="block font-body text-sm font-semibold text-text-secondary">Reason for cancellation</label>
              <div className="flex flex-wrap gap-2">
                {CANCEL_REASON_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    onClick={() => { setCancelReason(preset); setCancelCustomReason(""); }}
                    disabled={cancellingBooking}
                    className={[
                      "rounded-lg border px-3 py-1.5 font-body text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-50",
                      cancelReason === preset
                        ? "border-red-400 bg-red-50 text-red-700"
                        : "border-border bg-white text-text-secondary hover:bg-bg-light",
                    ].join(" ")}
                  >
                    {preset}
                  </button>
                ))}
                <button
                  onClick={() => setCancelReason("__custom__")}
                  disabled={cancellingBooking}
                  className={[
                    "rounded-lg border px-3 py-1.5 font-body text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-50",
                    cancelReason === "__custom__"
                      ? "border-red-400 bg-red-50 text-red-700"
                      : "border-border bg-white text-text-secondary hover:bg-bg-light",
                  ].join(" ")}
                >
                  Other reason…
                </button>
              </div>

              {cancelReason === "__custom__" && (
                <div>
                  <label htmlFor="cancel-custom-patient" className="sr-only">Custom cancellation reason</label>
                  <textarea
                    id="cancel-custom-patient"
                    rows={2}
                    value={cancelCustomReason}
                    onChange={(e) => setCancelCustomReason(e.target.value)}
                    disabled={cancellingBooking}
                    placeholder="Enter reason…"
                    className="w-full rounded-lg border border-border bg-white px-3 py-2 font-body text-sm text-text-primary placeholder:text-text-secondary/60 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary resize-y disabled:opacity-50"
                  />
                </div>
              )}
            </div>

            {cancelBookingError && (
              <div className="mt-4 rounded-lg border border-danger/40 bg-danger/10 px-4 py-3">
                <p className="font-body text-sm text-danger">{cancelBookingError}</p>
              </div>
            )}

            <div className="mt-6 flex gap-2">
              <button
                onClick={submitCancelBooking}
                disabled={cancellingBooking}
                className="inline-flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2 font-body text-sm font-semibold text-white hover:bg-red-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
              >
                {cancellingBooking ? (
                  <>
                    <svg className="h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
                    </svg>
                    Cancelling…
                  </>
                ) : "Confirm Cancellation"}
              </button>
              <button
                onClick={() => setCancelBooking(null)}
                disabled={cancellingBooking}
                className="rounded-lg border border-border bg-white px-4 py-2 font-body text-sm font-semibold text-text-primary hover:bg-bg-light transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                Go Back
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===== Add Patient Modal ===== */}
      {showAddPatient && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={() => !savingNewPatient && setShowAddPatient(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Add patient"
        >
          <div
            className="w-full max-w-lg rounded-2xl border border-border bg-white p-6 shadow-xl max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-heading text-lg font-bold text-text-primary">
                {apAddVisit ? "New Walk-in Patient + Visit" : "Add Patient"}
              </h2>
              <button
                onClick={() => setShowAddPatient(false)}
                disabled={savingNewPatient}
                aria-label="Close"
                className="rounded-lg p-1 text-text-secondary hover:bg-bg-light transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-50"
              >
                <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            {/* Patient Profile Fields */}
            <div className="space-y-4">
              <p className="font-body text-xs font-semibold uppercase tracking-wider text-text-secondary">Patient Information</p>
              <div>
                <label htmlFor="ap-name" className="block font-body text-sm font-semibold text-text-secondary mb-1">Full Name <span className="text-danger">*</span></label>
                <input id="ap-name" type="text" value={apName} onChange={(e) => setApName(e.target.value)} disabled={savingNewPatient} placeholder="Patient full name" className="w-full rounded-lg border border-border bg-white px-3 py-2 font-body text-sm text-text-primary placeholder:text-text-secondary/60 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary disabled:opacity-50" />
              </div>
              <div>
                <label htmlFor="ap-phone" className="block font-body text-sm font-semibold text-text-secondary mb-1">Phone <span className="text-danger">*</span></label>
                <input id="ap-phone" type="tel" value={apPhone} onChange={(e) => setApPhone(e.target.value)} disabled={savingNewPatient} placeholder="+977-98XXXXXXXX" className="w-full rounded-lg border border-border bg-white px-3 py-2 font-body text-sm text-text-primary placeholder:text-text-secondary/60 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary disabled:opacity-50" />
              </div>
              <div>
                <label htmlFor="ap-email" className="block font-body text-sm font-semibold text-text-secondary mb-1">Email <span className="font-normal text-text-secondary/60">(optional)</span></label>
                <input id="ap-email" type="email" value={apEmail} onChange={(e) => setApEmail(e.target.value)} disabled={savingNewPatient} placeholder="patient@example.com" className="w-full rounded-lg border border-border bg-white px-3 py-2 font-body text-sm text-text-primary placeholder:text-text-secondary/60 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary disabled:opacity-50" />
              </div>
              <div>
                <label htmlFor="ap-dob" className="block font-body text-sm font-semibold text-text-secondary mb-1">Date of Birth <span className="font-normal text-text-secondary/60">(optional)</span></label>
                <input id="ap-dob" type="date" value={apDob} onChange={(e) => setApDob(e.target.value)} disabled={savingNewPatient} className="w-full rounded-lg border border-border bg-white px-3 py-2 font-body text-sm text-text-primary focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary disabled:opacity-50" />
              </div>
              <div>
                <label htmlFor="ap-notes" className="block font-body text-sm font-semibold text-text-secondary mb-1">General Patient Notes <span className="font-normal text-text-secondary/60">(optional)</span></label>
                <textarea id="ap-notes" rows={2} value={apNotes} onChange={(e) => setApNotes(e.target.value)} disabled={savingNewPatient} placeholder="Allergies, chronic conditions, etc." className="w-full rounded-lg border border-border bg-white px-3 py-2 font-body text-sm text-text-primary placeholder:text-text-secondary/60 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary resize-y disabled:opacity-50" />
              </div>
              <div>
                <label htmlFor="ap-id-notes" className="block font-body text-sm font-semibold text-text-secondary mb-1">Identity / Contact Notes <span className="font-normal text-text-secondary/60">(optional)</span></label>
                <textarea id="ap-id-notes" rows={2} value={apIdentityNotes} onChange={(e) => setApIdentityNotes(e.target.value)} disabled={savingNewPatient} placeholder="Alternate contacts, family member details…" className="w-full rounded-lg border border-border bg-white px-3 py-2 font-body text-sm text-text-primary placeholder:text-text-secondary/60 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary resize-y disabled:opacity-50" />
              </div>
            </div>

            {/* Toggle walk-in visit (only with patient_visits for linked specialists) */}
            {!apAddVisit && canAccessPatientVisits && (
              <button
                onClick={() => { setApAddVisit(true); setApVisitDate(todayAD()); }}
                disabled={savingNewPatient}
                className="mt-4 inline-flex items-center gap-1.5 font-body text-sm font-semibold text-accent hover:text-accent-hover transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded disabled:opacity-50"
              >
                <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
                </svg>
                Also add a walk-in visit record
              </button>
            )}

            {/* Walk-in Visit Fields */}
            {apAddVisit && (
              <div className="mt-5 pt-5 border-t border-border space-y-4">
                <div className="flex items-center justify-between">
                  <p className="font-body text-xs font-semibold uppercase tracking-wider text-text-secondary">Walk-in Visit Record</p>
                  <button
                    onClick={() => setApAddVisit(false)}
                    disabled={savingNewPatient}
                    className="font-body text-xs text-text-secondary hover:text-danger transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded disabled:opacity-50"
                  >
                    Remove
                  </button>
                </div>
                <p className="font-body text-xs text-text-secondary">Enter at least one clinical detail.</p>
                <div>
                  <label htmlFor="ap-v-date" className="block font-body text-sm font-semibold text-text-secondary mb-1">Visit Date <span className="text-danger">*</span></label>
                  <input id="ap-v-date" type="date" value={apVisitDate} onChange={(e) => setApVisitDate(e.target.value)} disabled={savingNewPatient} className="w-full rounded-lg border border-border bg-white px-3 py-2 font-body text-sm text-text-primary focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary disabled:opacity-50" />
                </div>
                <div>
                  <label htmlFor="ap-v-complaint" className="block font-body text-sm font-semibold text-text-secondary mb-1">
                    Problem / Reason for Visit <span className="text-danger" aria-hidden="true">*</span>
                  </label>
                  <input
                    id="ap-v-complaint"
                    type="text"
                    value={apVisitComplaint}
                    onChange={(e) => {
                      setApVisitComplaint(e.target.value);
                      if (apVisitProblemError) setApVisitProblemError(null);
                      if (e.target.value.trim() && apVisitClinicalError) setApVisitClinicalError(null);
                    }}
                    disabled={savingNewPatient}
                    placeholder="e.g. Headache, follow-up"
                    aria-required="true"
                    aria-invalid={!!apVisitProblemError}
                    aria-describedby={apVisitProblemError ? "ap-v-complaint-error" : undefined}
                    className={`w-full rounded-lg border bg-white px-3 py-2 font-body text-sm text-text-primary placeholder:text-text-secondary/60 focus:outline-none focus:ring-2 disabled:opacity-50 ${apVisitProblemError ? "border-red-400 focus:ring-red-400" : "border-border focus:border-primary focus:ring-primary"}`}
                  />
                  {apVisitProblemError && (
                    <p id="ap-v-complaint-error" className="mt-1 font-body text-xs text-danger" role="alert">{apVisitProblemError}</p>
                  )}
                </div>
                <div>
                  <label htmlFor="ap-v-notes" className="block font-body text-sm font-semibold text-text-secondary mb-1">Doctor Notes</label>
                  <textarea id="ap-v-notes" rows={2} value={apVisitNotes} onChange={(e) => setApVisitNotes(e.target.value)} disabled={savingNewPatient} placeholder="Examination findings, diagnosis…" className="w-full rounded-lg border border-border bg-white px-3 py-2 font-body text-sm text-text-primary placeholder:text-text-secondary/60 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary resize-y disabled:opacity-50" />
                </div>
                <div>
                  <label htmlFor="ap-v-medicines" className="block font-body text-sm font-semibold text-text-secondary mb-1">Prescribed Medicines</label>
                  <textarea id="ap-v-medicines" rows={2} value={apVisitMedicines} onChange={(e) => setApVisitMedicines(e.target.value)} disabled={savingNewPatient} placeholder="Medicine name, dosage, duration…" className="w-full rounded-lg border border-border bg-white px-3 py-2 font-body text-sm text-text-primary placeholder:text-text-secondary/60 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary resize-y disabled:opacity-50" />
                </div>
                <div>
                  <label htmlFor="ap-v-followup" className="block font-body text-sm font-semibold text-text-secondary mb-1">Follow-up Instructions</label>
                  <textarea id="ap-v-followup" rows={2} value={apVisitFollowUp} onChange={(e) => setApVisitFollowUp(e.target.value)} disabled={savingNewPatient} placeholder="Return in 2 weeks…" className="w-full rounded-lg border border-border bg-white px-3 py-2 font-body text-sm text-text-primary placeholder:text-text-secondary/60 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary resize-y disabled:opacity-50" />
                </div>
                <div>
                  <label htmlFor="ap-v-condition" className="block font-body text-sm font-semibold text-text-secondary mb-1">Condition / Status</label>
                  <input id="ap-v-condition" type="text" value={apVisitCondition} onChange={(e) => setApVisitCondition(e.target.value)} disabled={savingNewPatient} placeholder="e.g. Improving, Stable" className="w-full rounded-lg border border-border bg-white px-3 py-2 font-body text-sm text-text-primary placeholder:text-text-secondary/60 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary disabled:opacity-50" />
                </div>
                {apVisitClinicalError && (
                  <p className="font-body text-xs text-danger" role="alert">{apVisitClinicalError}</p>
                )}
              </div>
            )}

            {addPatientError && (
              <div className="mt-4 rounded-lg border border-danger/40 bg-danger/10 px-4 py-3">
                <p className="font-body text-sm text-danger">{addPatientError}</p>
              </div>
            )}

            <div className="mt-6 flex gap-2">
              <button
                onClick={submitAddPatient}
                disabled={savingNewPatient || !apName.trim() || !apPhone.trim() || (apAddVisit && !apVisitDate)}
                className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 font-body text-sm font-semibold text-white hover:bg-primary/90 transition-colors disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                {savingNewPatient ? (
                  <>
                    <svg className="h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
                    </svg>
                    Saving…
                  </>
                ) : apAddVisit ? "Create Patient & Save Visit" : "Create Patient"}
              </button>
              <button
                onClick={() => setShowAddPatient(false)}
                disabled={savingNewPatient}
                className="rounded-lg border border-border bg-white px-4 py-2 font-body text-sm font-semibold text-text-primary hover:bg-bg-light transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===== Walk-in Visit Search Modal ===== */}
      {showWalkinSearch && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={() => setShowWalkinSearch(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Walk-in visit"
        >
          <div
            className="w-full max-w-md rounded-2xl border border-border bg-white p-6 shadow-xl max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-heading text-lg font-bold text-text-primary">Walk-in Visit</h2>
              <button
                onClick={() => setShowWalkinSearch(false)}
                aria-label="Close"
                className="rounded-lg p-1 text-text-secondary hover:bg-bg-light transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            <p className="font-body text-sm text-text-secondary mb-4">Search for an existing patient, or create a new patient record with a walk-in visit.</p>

            {/* Search existing */}
            <div className="mb-4">
              <label htmlFor="walkin-search" className="block font-body text-sm font-semibold text-text-secondary mb-1">Search Existing Patient</label>
              <div className="flex gap-2">
                <input
                  id="walkin-search"
                  type="text"
                  value={walkinSearchInput}
                  onChange={(e) => setWalkinSearchInput(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") searchWalkinPatient(walkinSearchInput); }}
                  placeholder="Name, phone, email, DOB…"
                  className="flex-1 rounded-lg border border-border bg-white px-3 py-2 font-body text-sm text-text-primary placeholder:text-text-secondary/60 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary"
                />
                <button
                  onClick={() => searchWalkinPatient(walkinSearchInput)}
                  disabled={walkinSearching || !walkinSearchInput.trim()}
                  className="rounded-lg bg-primary px-3 py-2 font-body text-sm font-semibold text-white hover:bg-primary/90 transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  {walkinSearching ? "…" : "Search"}
                </button>
              </div>
            </div>

            {/* Search results */}
            {walkinSearchResults.length > 0 && (
              <div className="mb-4 space-y-2 max-h-48 overflow-y-auto">
                {walkinSearchResults.map((p) => (
                  <button
                    key={p.id}
                    onClick={() => openWalkinVisitForPatient(p.id)}
                    className="w-full text-left rounded-xl border border-border bg-white p-3 hover:border-primary/40 hover:bg-primary/5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    <p className="font-body text-sm font-semibold text-text-primary">{p.name}</p>
                    <p className="font-body text-xs text-text-secondary">{p.phone}{p.email ? ` · ${p.email}` : ""}</p>
                  </button>
                ))}
              </div>
            )}
            {walkinSearchInput.trim() && !walkinSearching && walkinSearchResults.length === 0 && (
              <p className="mb-4 font-body text-sm text-text-secondary">No existing patients found.</p>
            )}

            {/* Create new patient option */}
            <div className="border-t border-border pt-4">
              <p className="font-body text-xs text-text-secondary mb-3">Patient not found? Create a new record with a walk-in visit.</p>
              <button
                onClick={() => { setShowWalkinSearch(false); openAddPatient(true); }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-4 py-2 font-body text-sm font-semibold text-white hover:bg-accent-hover transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M19 7.5v3m0 0v3m0-3h3m-3 0h-3m-2.25-4.125a3.375 3.375 0 11-6.75 0 3.375 3.375 0 016.75 0zM4 19.235v-.11a6.375 6.375 0 0112.75 0v.109A12.318 12.318 0 0110.374 21c-2.331 0-4.512-.645-6.374-1.766z" />
                </svg>
                New Patient + Walk-in Visit
              </button>
            </div>
          </div>
        </div>
      )}
      {/* ===== Delete Patient Modal ===== */}
      {deletePatientOpen && selectedPatient && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={() => !deletePatientDeleting && setDeletePatientOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Delete patient"
        >
          <div
            className="w-full max-w-md rounded-2xl border border-border bg-white p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Safe Delete confirmation */}
            {deletePatientMode === "safe" && (
              <>
                <div className="flex items-center justify-between mb-4">
                  <h2 className="font-heading text-lg font-bold text-text-primary">Delete Patient</h2>
                  <button
                    onClick={() => setDeletePatientOpen(false)}
                    disabled={deletePatientDeleting}
                    aria-label="Close"
                    className="rounded-lg p-1 text-text-secondary hover:bg-bg-light transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-50"
                  >
                    <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                    </svg>
                  </button>
                </div>
                <div className="mb-4 rounded-xl border border-green-200 bg-green-50 px-4 py-3">
                  <p className="font-body text-sm font-semibold text-green-800">This patient has no protected clinical or financial history.</p>
                  <p className="font-body text-xs text-green-700 mt-1">All linked cancelled bookings and the patient record will be permanently removed.</p>
                </div>
                <div className="mb-4 space-y-1 font-body text-sm text-text-secondary">
                  <p><span className="font-semibold text-text-primary">{selectedPatient.name}</span> · {selectedPatient.phone}</p>
                  <p>{patientBookings.length} booking{patientBookings.length !== 1 ? "s" : ""} · {patientVisits.length} visit{patientVisits.length !== 1 ? "s" : ""}</p>
                </div>
                <div className="mb-4">
                  <label htmlFor="delete-confirm-input" className="block font-body text-sm font-semibold text-text-secondary mb-1">
                    Type <span className="font-mono font-bold text-danger">DELETE</span> to confirm
                  </label>
                  <input
                    id="delete-confirm-input"
                    type="text"
                    value={deletePatientConfirmText}
                    onChange={(e) => setDeletePatientConfirmText(e.target.value)}
                    disabled={deletePatientDeleting}
                    placeholder="DELETE"
                    className="w-full rounded-lg border border-border bg-white px-3 py-2 font-body text-sm text-text-primary placeholder:text-text-secondary/40 focus:border-danger focus:outline-none focus:ring-2 focus:ring-danger disabled:opacity-50"
                    autoComplete="off"
                  />
                </div>
                {deletePatientError && (
                  <div className="mb-4 rounded-lg border border-danger/40 bg-danger/10 px-4 py-2">
                    <p className="font-body text-sm text-danger">{deletePatientError}</p>
                  </div>
                )}
                <div className="flex gap-2">
                  <button
                    onClick={handleDeletePatientConfirm}
                    disabled={deletePatientDeleting || deletePatientConfirmText !== "DELETE"}
                    className="inline-flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2 font-body text-sm font-semibold text-white hover:bg-red-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
                  >
                    {deletePatientDeleting ? (
                      <>
                        <svg className="h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
                          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
                        </svg>
                        Deleting…
                      </>
                    ) : "Permanently Delete Patient"}
                  </button>
                  <button
                    onClick={() => setDeletePatientOpen(false)}
                    disabled={deletePatientDeleting}
                    className="rounded-lg border border-border bg-white px-4 py-2 font-body text-sm font-semibold text-text-primary hover:bg-bg-light transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    Cancel
                  </button>
                </div>
              </>
            )}

            {/* Force Delete confirmation */}
            {deletePatientMode === "force" && (
              <>
                <div className="flex items-center justify-between mb-4">
                  <h2 className="font-heading text-lg font-bold text-red-800">Force Delete</h2>
                  <button
                    onClick={() => setDeletePatientOpen(false)}
                    disabled={deletePatientDeleting}
                    aria-label="Close"
                    className="rounded-lg p-1 text-text-secondary hover:bg-bg-light transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-50"
                  >
                    <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                    </svg>
                  </button>
                </div>
                <div className="mb-4 rounded-xl border border-red-400 bg-red-100 px-4 py-3">
                  <p className="font-body text-sm font-bold text-red-900">This Cannot Be Undone</p>
                  <p className="font-body text-xs text-red-800 mt-1">
                    This patient has records that would normally prevent deletion. Force Delete will permanently remove all linked bookings, visit history, payment records, and receipt tokens. Receipt URLs will stop working.
                  </p>
                </div>
                {deletePatientSummary ? (
                  <div className="mb-4 rounded-xl border border-red-200 bg-white px-4 py-3 space-y-1 font-body text-sm">
                    <p className="font-semibold text-text-primary">{selectedPatient.name} · {selectedPatient.phone}</p>
                    <p className="text-text-secondary">{deletePatientSummary.bookings} booking{deletePatientSummary.bookings !== 1 ? "s" : ""}</p>
                    <p className="text-text-secondary">{deletePatientSummary.visits} clinical visit{deletePatientSummary.visits !== 1 ? "s" : ""}</p>
                    {deletePatientSummary.protected_bookings > 0 && (
                      <p className="text-red-700">{deletePatientSummary.protected_bookings} paid / protected booking{deletePatientSummary.protected_bookings !== 1 ? "s" : ""}</p>
                    )}
                  </div>
                ) : (
                  <div className="mb-4 space-y-1 font-body text-sm text-text-secondary">
                    <p><span className="font-semibold text-text-primary">{selectedPatient.name}</span> · {selectedPatient.phone}</p>
                    <p>{patientBookings.length} booking{patientBookings.length !== 1 ? "s" : ""} · {patientVisits.length} visit{patientVisits.length !== 1 ? "s" : ""}</p>
                  </div>
                )}
                <div className="mb-4">
                  <label htmlFor="force-delete-confirm-input" className="block font-body text-sm font-semibold text-text-secondary mb-1">
                    Type <span className="font-mono font-bold text-red-700">FORCE DELETE</span> to confirm
                  </label>
                  <input
                    id="force-delete-confirm-input"
                    type="text"
                    value={deletePatientConfirmText}
                    onChange={(e) => setDeletePatientConfirmText(e.target.value)}
                    disabled={deletePatientDeleting}
                    placeholder="FORCE DELETE"
                    className="w-full rounded-lg border border-red-300 bg-white px-3 py-2 font-body text-sm text-text-primary placeholder:text-text-secondary/40 focus:border-red-500 focus:outline-none focus:ring-2 focus:ring-red-500 disabled:opacity-50"
                    autoComplete="off"
                  />
                </div>
                {deletePatientError && (
                  <div className="mb-4 rounded-lg border border-danger/40 bg-danger/10 px-4 py-2">
                    <p className="font-body text-sm text-danger">{deletePatientError}</p>
                  </div>
                )}
                <div className="flex gap-2">
                  <button
                    onClick={handleDeletePatientConfirm}
                    disabled={deletePatientDeleting || deletePatientConfirmText !== "FORCE DELETE"}
                    className="inline-flex items-center gap-2 rounded-lg bg-red-700 px-4 py-2 font-body text-sm font-semibold text-white hover:bg-red-800 transition-colors disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
                  >
                    {deletePatientDeleting ? (
                      <>
                        <svg className="h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
                          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
                        </svg>
                        Deleting…
                      </>
                    ) : "Permanently Delete Patient and All Records"}
                  </button>
                  <button
                    onClick={() => setDeletePatientOpen(false)}
                    disabled={deletePatientDeleting}
                    className="rounded-lg border border-border bg-white px-4 py-2 font-body text-sm font-semibold text-text-primary hover:bg-bg-light transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    Cancel
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

    </>
  );
}
