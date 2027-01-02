import { NextRequest, NextResponse } from "next/server";
import { verifyAdmin } from "@/lib/adminAuth";
import { getEmailNotificationSettings } from "@/lib/serverSettings";
import { sendEmail, EMAIL_FROM } from "@/lib/email/resend";

export async function POST(request: NextRequest) {
  const auth = await verifyAdmin(request, { requiredPermission: "settings_email" });
  if (auth instanceof NextResponse) return auth;

  let body: { toEmail?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }

  const toEmail = typeof body.toEmail === "string" ? body.toEmail.trim() : "";
  if (!toEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(toEmail)) {
    return NextResponse.json({ error: "A valid recipient email address is required." }, { status: 400 });
  }

  // Load current saved settings so the test reflects exactly what emails will look like.
  const notif = await getEmailNotificationSettings();

  // Build a simple test email HTML body.
  const match = EMAIL_FROM.match(/<([^>]+)>/);
  const address = match ? match[1] : EMAIL_FROM;
  const fromDisplay = notif.email_sender_name
    ? `${notif.email_sender_name} <${address}>`
    : EMAIL_FROM;

  const html = `
    <div style="font-family:sans-serif;max-width:560px;margin:0 auto;padding:24px;">
      <div style="background:#1e40af;border-radius:8px 8px 0 0;padding:20px 24px;">
        <h1 style="color:#fff;margin:0;font-size:20px;">${notif.email_sender_name || "Dr. Bishnu Acharya Clinic"}</h1>
      </div>
      <div style="background:#fff;border:1px solid #e2e8f0;border-top:none;border-radius:0 0 8px 8px;padding:24px;">
        <h2 style="margin:0 0 8px;color:#1e293b;font-size:18px;">Test Email</h2>
        <p style="color:#64748b;font-size:14px;margin:0 0 16px;">
          This is a test email sent from your <strong>Email Settings</strong> configuration.
        </p>
        <div style="background:#f1f5f9;border-radius:8px;padding:12px 16px;font-size:13px;color:#334155;">
          <p style="margin:0;"><strong>From:</strong> ${fromDisplay}</p>
          ${notif.email_reply_to ? `<p style="margin:4px 0 0;"><strong>Reply-To:</strong> ${notif.email_reply_to}</p>` : ""}
          <p style="margin:4px 0 0;"><strong>Sent to:</strong> ${toEmail}</p>
        </div>
        <p style="color:#64748b;font-size:13px;margin:16px 0 0;">
          If you received this email, your Resend configuration is working correctly.
        </p>
      </div>
    </div>
  `;

  const text = `Test Email\n\nThis is a test email sent from your Email Settings configuration.\n\nFrom: ${fromDisplay}\nSent to: ${toEmail}\n\nIf you received this email, your Resend configuration is working correctly.`;

  const sent = await sendEmail({
    to: toEmail,
    subject: "Test Email — Email Settings",
    html,
    text,
    senderName: notif.email_sender_name || undefined,
    replyTo:    notif.email_reply_to    || undefined,
  });

  if (!sent) {
    return NextResponse.json({ error: "Failed to send test email. Check that RESEND_API_KEY is configured." }, { status: 500 });
  }

  return NextResponse.json({ success: true });
}
