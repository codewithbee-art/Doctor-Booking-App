import { sendEmail, ADMIN_EMAIL } from "./resend";
import {
  OrderEmailData,
  orderCustomerHtml,
  orderCustomerText,
  orderAdminHtml,
  orderAdminText,
  BookingEmailData,
  bookingPatientHtml,
  bookingPatientText,
  bookingAdminHtml,
  bookingAdminText,
  SpecialistBookingEmailData,
  specialistPatientHtml,
  specialistPatientText,
  specialistAdminHtml,
  specialistAdminText,
  LowStockAlertData,
  lowStockAlertHtml,
  lowStockAlertText,
  EmailBrand,
} from "./templates";

export type { EmailBrand };
export type { OrderEmailData, BookingEmailData, SpecialistBookingEmailData };

/** Partial notification settings — all fields optional so callers can pass whatever they fetched. */
export interface EmailNotificationSettings {
  email_sender_name?: string;
  email_reply_to?: string;
  notify_patient_booking?: boolean;
  notify_patient_specialist?: boolean;
  notify_patient_order?: boolean;
  /** Comma-separated list of admin email addresses. Falls back to ADMIN_NOTIFICATION_EMAIL env if null/empty. */
  admin_alert_emails?: string;
  notify_admin_booking?: boolean;
  notify_admin_late_phone?: boolean;
  notify_admin_specialist?: boolean;
  notify_admin_order?: boolean;
  notify_admin_low_stock?: boolean;
}

interface EmailResult {
  customerEmailSent: boolean;
  adminEmailSent: boolean;
}

/** Parse and validate a comma-separated admin email list. Falls back to the env var. */
function resolveAdminRecipients(notif?: EmailNotificationSettings): string[] {
  const raw = notif?.admin_alert_emails ?? ADMIN_EMAIL;
  return raw
    .split(",")
    .map((e) => e.trim())
    .filter((e) => e && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e));
}

/* ------------------------------------------------------------------ */
/*  Shop order emails                                                  */
/* ------------------------------------------------------------------ */

export async function sendOrderEmails(
  data: OrderEmailData,
  brand?: EmailBrand,
  notif?: EmailNotificationSettings
): Promise<EmailResult> {
  const result: EmailResult = { customerEmailSent: false, adminEmailSent: false };
  const senderName = notif?.email_sender_name;
  const replyTo    = notif?.email_reply_to;

  // Patient email
  if (data.customerEmail && (notif?.notify_patient_order ?? true)) {
    try {
      result.customerEmailSent = await sendEmail({
        to: data.customerEmail,
        subject: `Order Received: ${data.orderNumber}`,
        html: orderCustomerHtml(data, brand),
        text: orderCustomerText(data),
        senderName,
        replyTo,
      });
    } catch (err) {
      console.error("[email] order customer email failed:", err instanceof Error ? err.message : String(err));
    }
  }

  // Admin email
  const adminRecipients = resolveAdminRecipients(notif);
  if (adminRecipients.length > 0 && (notif?.notify_admin_order ?? true)) {
    try {
      result.adminEmailSent = await sendEmail({
        to: adminRecipients,
        subject: `New Shop Order: ${data.orderNumber}`,
        html: orderAdminHtml(data, brand),
        text: orderAdminText(data),
        senderName,
        replyTo,
      });
    } catch (err) {
      console.error("[email] order admin email failed:", err instanceof Error ? err.message : String(err));
    }
  }

  // Low-stock alert (separate email, only if there are affected items)
  const lowStockItems = data.lowStockItems ?? [];
  if (lowStockItems.length > 0 && adminRecipients.length > 0 && (notif?.notify_admin_low_stock ?? true)) {
    try {
      const alertData: LowStockAlertData = { items: lowStockItems, orderNumber: data.orderNumber };
      await sendEmail({
        to: adminRecipients,
        subject: `⚠ Low Stock Alert: Order ${data.orderNumber}`,
        html: lowStockAlertHtml(alertData, brand),
        text: lowStockAlertText(alertData),
        senderName,
        replyTo,
      });
    } catch (err) {
      console.error("[email] low-stock alert failed:", err instanceof Error ? err.message : String(err));
    }
  }

  return result;
}

/* ------------------------------------------------------------------ */
/*  Booking emails (regular + counselling)                             */
/* ------------------------------------------------------------------ */

export async function sendBookingEmails(
  data: BookingEmailData,
  brand?: EmailBrand,
  notif?: EmailNotificationSettings
): Promise<EmailResult> {
  const result: EmailResult = { customerEmailSent: false, adminEmailSent: false };
  const isCounselling = data.bookingType === "counselling";
  const senderName    = notif?.email_sender_name;
  const replyTo       = notif?.email_reply_to;

  // Patient email
  if (data.patientEmail && (notif?.notify_patient_booking ?? true)) {
    try {
      const subjectPrefix = isCounselling
        ? "Private Counselling Booking Received"
        : "Booking Received";
      result.customerEmailSent = await sendEmail({
        to: data.patientEmail,
        subject: `${subjectPrefix}: ${data.bookingReference}`,
        html: bookingPatientHtml(data, brand),
        text: bookingPatientText(data),
        senderName,
        replyTo,
      });
    } catch (err) {
      console.error("[email] booking patient email failed:", err instanceof Error ? err.message : String(err));
    }
  }

  // Admin email — late-mode phone bookings use a separate toggle
  const adminRecipients = resolveAdminRecipients(notif);
  const shouldNotifyAdmin = data.isLateModePhone
    ? (notif?.notify_admin_late_phone ?? true)
    : (notif?.notify_admin_booking ?? true);

  if (adminRecipients.length > 0 && shouldNotifyAdmin) {
    try {
      const subjectPrefix = isCounselling
        ? "New Private Counselling Booking"
        : data.isLateModePhone
          ? "⚡ Last-Minute Phone Booking"
          : "New Booking";
      result.adminEmailSent = await sendEmail({
        to: adminRecipients,
        subject: `${subjectPrefix}: ${data.bookingReference}`,
        html: bookingAdminHtml(data, brand),
        text: bookingAdminText(data),
        senderName,
        replyTo,
      });
    } catch (err) {
      console.error("[email] booking admin email failed:", err instanceof Error ? err.message : String(err));
    }
  }

  return result;
}

/* ------------------------------------------------------------------ */
/*  Specialist booking emails                                          */
/* ------------------------------------------------------------------ */

export async function sendSpecialistBookingEmails(
  data: SpecialistBookingEmailData,
  brand?: EmailBrand,
  notif?: EmailNotificationSettings
): Promise<EmailResult> {
  const result: EmailResult = { customerEmailSent: false, adminEmailSent: false };
  const senderName = notif?.email_sender_name;
  const replyTo    = notif?.email_reply_to;

  // Patient email
  if (data.patientEmail && (notif?.notify_patient_specialist ?? true)) {
    try {
      result.customerEmailSent = await sendEmail({
        to: data.patientEmail,
        subject: `Specialist Booking Received: ${data.bookingReference}`,
        html: specialistPatientHtml(data, brand),
        text: specialistPatientText(data),
        senderName,
        replyTo,
      });
    } catch (err) {
      console.error("[email] specialist patient email failed:", err instanceof Error ? err.message : String(err));
    }
  }

  // Admin email
  const adminRecipients = resolveAdminRecipients(notif);
  if (adminRecipients.length > 0 && (notif?.notify_admin_specialist ?? true)) {
    try {
      result.adminEmailSent = await sendEmail({
        to: adminRecipients,
        subject: `New Specialist Booking: ${data.bookingReference}`,
        html: specialistAdminHtml(data, brand),
        text: specialistAdminText(data),
        senderName,
        replyTo,
      });
    } catch (err) {
      console.error("[email] specialist admin email failed:", err instanceof Error ? err.message : String(err));
    }
  }

  return result;
}
