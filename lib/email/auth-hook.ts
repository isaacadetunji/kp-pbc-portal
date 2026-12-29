import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { publicEnv } from "@/lib/env";
import { renderNoticeEmail, type EmailBrand } from "./templates";
import type { EmailMessage } from "./provider";

/**
 * Supabase "Send Email" hook: Supabase Auth hands each sign-in e-mail to the
 * portal, which sends it from the firm's mailbox like every other message.
 */
export interface AuthEmailPayload {
  user: { email: string; new_email?: string; user_metadata?: { full_name?: string } };
  email_data: { token: string; token_hash: string; token_new?: string; token_hash_new?: string; redirect_to?: string; email_action_type: string };
}

/** Standard Webhooks signature: HMAC-SHA256 of "id.timestamp.body", base64. */
export function verifyHook(secrets: string, headers: Headers, body: string, now = Date.now()): boolean {
  const id = headers.get("webhook-id"), ts = headers.get("webhook-timestamp"), given = headers.get("webhook-signature");
  if (!id || !ts || !given || !(Math.abs(now / 1000 - Number(ts)) <= 300)) return false;
  const signatures = given.split(" ").filter((s) => s.startsWith("v1,")).map((s) => Buffer.from(s.slice(3), "base64"));
  return secrets.split("|").some((s) => {
    const key = Buffer.from(s.trim().replace(/^v1,/, "").replace(/^whsec_/, ""), "base64");
    if (key.length < 16) return false;
    const want = createHmac("sha256", key).update(`${id}.${ts}.${body}`).digest();
    return signatures.some((g) => g.length === want.length && timingSafeEqual(g, want));
  });
}

/** The page the link opens. It asks for one click, because mail scanners such as
 *  Outlook Safe Links open links on their own and would use up a one-time link. */
function openLink(tokenHash: string, type: string, redirectTo?: string): string {
  const site = publicEnv.siteUrl.replace(/\/$/, "");
  let next = "/";
  try {
    const u = new URL(redirectTo || site);
    next = u.pathname === "/auth/confirm" ? u.searchParams.get("next") ?? "/" : u.pathname;
  } catch { /* keep the home page */ }
  return `${site}/auth/continue?${new URLSearchParams({ token_hash: tokenHash, type, next })}`;
}

export function authEmails(p: AuthEmailPayload, brand: EmailBrand): EmailMessage[] {
  const { user, email_data: d } = p;
  const name = user.user_metadata?.full_name ?? null;
  const make = (to: string, n: { subject: string; heading: string; body: string; cta?: { label: string; url: string }; code?: string }): EmailMessage =>
    ({ to, private: true, ...renderNoticeEmail({ brand, name, email: to, ...n }) });
  const link = (label: string, type = d.email_action_type) => ({ label, url: openLink(d.token_hash, type, d.redirect_to) });

  switch (d.email_action_type) {
    case "invite":
    case "signup":
      return [make(user.email, { subject: `You have been invited to ${brand.portalName}`, heading: `You have been invited to ${brand.portalName}`, body: `${brand.firmName} has invited you to its secure portal. Accept the invitation and choose a password to get started.`, cta: link("Accept invitation") })];
    case "magiclink":
    case "email":
      return [make(user.email, { subject: `Your sign-in link for ${brand.portalName}`, heading: "Your sign-in link", body: "Use the button to sign in. The link works once and expires after an hour. If you did not ask for it, you can ignore this message.", cta: link("Sign in") })];
    case "recovery":
      return [make(user.email, { subject: `Reset your ${brand.portalName} password`, heading: "Reset your password", body: "Use the button to choose a new password. If you did not ask for this, you can ignore this message and your password stays the same.", cta: link("Choose a new password") })];
    case "reauthentication":
      return [make(user.email, { subject: `Your ${brand.portalName} code`, heading: "Confirm it is you", body: "Enter this code on the portal to continue:", code: d.token })];
    case "email_change": {
      /* Supabase pairs token_hash with the new address and token_hash_new with the current one. */
      const confirm = (to: string, hash: string) => make(to, { subject: `Confirm your new e-mail address for ${brand.portalName}`, heading: "Confirm your new e-mail address", body: `Confirm the change from ${user.email} to ${user.new_email ?? "the new address"}.`, cta: { label: "Confirm the change", url: openLink(hash, "email_change", d.redirect_to) } });
      return [
        ...(d.token_hash_new ? [confirm(user.email, d.token_hash_new)] : []),
        ...(user.new_email && d.token_hash ? [confirm(user.new_email, d.token_hash)] : []),
      ];
    }
    default:
      return [make(user.email, { subject: `A change to your ${brand.portalName} account`, heading: "Your account was changed", body: `This change was made: ${d.email_action_type.replace(/_notification$/, "").replace(/_/g, " ")}. If it was not you, contact ${brand.firmName} straight away.` })];
  }
}
