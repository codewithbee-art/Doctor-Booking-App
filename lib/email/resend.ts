import { Resend } from "resend";

/**
 * Resend client — server-side only.
 * Returns null if RESEND_API_KEY is not configured.
 */
function getResendClient(): Resend | null {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) return null;
  return new Resend(apiKey);
}

export const EMAIL_FROM = process.env.EMAIL_FROM || "noreply@example.com";
export const ADMIN_EMAIL = process.env.ADMIN_NOTIFICATION_EMAIL || "";
export const SITE_URL =
  process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";
export const REPLY_TO = process.env.CLINIC_REPLY_TO_EMAIL || undefined;

/**
 * Build the `from` header.
 * - If `senderName` is provided, replace just the display name part while
 *   keeping the verified sending address from EMAIL_FROM.
 * - Otherwise return EMAIL_FROM as-is.
 */
function buildFrom(senderName?: string): string {
  if (!senderName) return EMAIL_FROM;
  const match = EMAIL_FROM.match(/<([^>]+)>/);
  const address = match ? match[1] : EMAIL_FROM;
  return `${senderName} <${address}>`;
}

/**
 * Send an email via Resend. Returns true on success, false on failure.
 * Never throws — failures are logged server-side and swallowed.
 *
 * @param senderName  Override the display name in the From header.
 * @param replyTo     Override the Reply-To address (falls back to REPLY_TO env).
 */
export async function sendEmail({
  to,
  subject,
  html,
  text,
  senderName,
  replyTo,
}: {
  to: string | string[];
  subject: string;
  html: string;
  text?: string;
  senderName?: string;
  replyTo?: string;
}): Promise<boolean> {
  const resend = getResendClient();
  if (!resend) {
    console.warn("[email] RESEND_API_KEY not configured — skipping email.");
    return false;
  }

  const effectiveReplyTo = replyTo || REPLY_TO;

  try {
    const { error } = await resend.emails.send({
      from: buildFrom(senderName),
      to,
      subject,
      html,
      text,
      ...(effectiveReplyTo ? { replyTo: effectiveReplyTo } : {}),
    });

    if (error) {
      console.error("[email] Resend error:", error.message);
      return false;
    }
    return true;
  } catch (err) {
    console.error(
      "[email] send failed:",
      err instanceof Error ? err.message : String(err)
    );
    return false;
  }
}
