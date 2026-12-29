import "server-only";
import type { EmailMessage, EmailProvider } from "./provider";

/**
 * Sends through the firm's Microsoft 365 with Microsoft Graph (application
 * sign-in, no mailbox password). docs/microsoft-365-email.md has the steps for
 * the Microsoft 365 administrator.
 */
export interface MicrosoftConfig {
  tenantId: string;
  clientId: string;
  clientSecret: string;
  /** Mailbox that sends, e.g. bridge@pedabo.net */
  sender: string;
  /** YYYY-MM-DD the secret stops working, so the portal can warn in time */
  secretExpires: string | null;
  loginUrl: string;
  graphUrl: string;
}

export function microsoftConfig(): MicrosoftConfig {
  const env = (k: string) => (process.env[k] ?? "").trim();
  return {
    tenantId: env("MS_TENANT_ID"),
    clientId: env("MS_CLIENT_ID"),
    clientSecret: env("MS_CLIENT_SECRET"),
    sender: env("MS_MAIL_SENDER"),
    secretExpires: /^\d{4}-\d{2}-\d{2}$/.test(env("MS_CLIENT_SECRET_EXPIRES")) ? env("MS_CLIENT_SECRET_EXPIRES") : null,
    loginUrl: env("MS_LOGIN_URL") || "https://login.microsoftonline.com",
    graphUrl: env("MS_GRAPH_URL") || "https://graph.microsoft.com",
  };
}

export function missingMicrosoftSettings(c: MicrosoftConfig): string[] {
  return ([["MS_TENANT_ID", c.tenantId], ["MS_CLIENT_ID", c.clientId], ["MS_CLIENT_SECRET", c.clientSecret], ["MS_MAIL_SENDER", c.sender]] as const)
    .filter(([, v]) => !v).map(([k]) => k);
}

let cached: { key: string; token: string; until: number } | null = null;

async function getToken(c: MicrosoftConfig): Promise<string> {
  const key = `${c.tenantId}/${c.clientId}/${c.clientSecret}`;
  if (cached?.key === key && cached.until > Date.now()) return cached.token;
  const res = await fetch(`${c.loginUrl}/${encodeURIComponent(c.tenantId)}/oauth2/v2.0/token`, {
    method: "POST",
    body: new URLSearchParams({ client_id: c.clientId, client_secret: c.clientSecret, scope: `https://graph.microsoft.com/.default`, grant_type: "client_credentials" }),
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });
  const body = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error?: string; error_description?: string };
  if (!res.ok || !body.access_token) throw new Error(signInProblem(res.status, body.error, body.error_description));
  cached = { key, token: body.access_token, until: Date.now() + Math.max(60, (body.expires_in ?? 3600) - 300) * 1000 };
  return cached.token;
}

function signInProblem(status: number, error = "", detail = ""): string {
  const code = /AADSTS\d+/.exec(detail)?.[0] ?? (error || `HTTP ${status}`);
  if (code === "AADSTS7000222") return `The Microsoft 365 client secret has expired. Create a new one in Microsoft Entra and update MS_CLIENT_SECRET (${code}).`;
  if (code === "AADSTS7000215") return `Microsoft 365 did not accept the client secret. Copy the secret's value, not its ID, into MS_CLIENT_SECRET (${code}).`;
  if (code === "AADSTS700016") return `Microsoft 365 does not know this application. Check MS_CLIENT_ID and MS_TENANT_ID (${code}).`;
  if (code === "AADSTS90002" || code === "AADSTS900023") return `Microsoft 365 does not know this organisation. Check MS_TENANT_ID (${code}).`;
  return `Microsoft 365 sign-in failed (${code}).`;
}

function sendProblem(c: MicrosoftConfig, status: number, code: string, message: string): string {
  if (status === 403) return `The portal may not send from ${c.sender}. Ask the Microsoft 365 administrator to check the Mail.Send permission and the mailbox it is limited to. New permissions can take up to 2 hours (${code}).`;
  if (status === 404) return `Microsoft 365 has no mailbox called ${c.sender}. Check MS_MAIL_SENDER (${code}).`;
  if (status === 429) return `Microsoft 365 is asking the portal to slow down. The message will be tried again on the next run (${code}).`;
  return `Microsoft 365 could not send the message: ${message || code} (${status}).`;
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function microsoftProvider(c: MicrosoftConfig, replyTo: string | null): EmailProvider {
  return {
    name: "microsoft",
    async send(msg: EmailMessage) {
      const missing = missingMicrosoftSettings(c);
      if (missing.length) throw new Error(`Microsoft 365 e-mail is not set up yet: ${missing.join(", ")} missing.`);
      const address = (a: string) => ({ emailAddress: { address: a } });
      const payload = JSON.stringify({
        message: {
          subject: msg.subject,
          body: { contentType: "HTML", content: msg.html },
          toRecipients: [address(msg.to)],
          ...(replyTo ? { replyTo: [address(replyTo)] } : {}),
          internetMessageHeaders: [
            { name: "X-Auto-Response-Suppress", value: "All" }, // no out-of-office replies to the portal
            ...(msg.key ? [{ name: "X-Entity-Ref-ID", value: msg.key.slice(0, 256) }] : []),
          ],
        },
        /* Sign-in links must not sit in the mailbox's Sent Items, where a colleague could open them. */
        saveToSentItems: !msg.private,
      });
      const urgent = Boolean(msg.private); // someone is waiting on the screen
      for (let attempt = 1; ; attempt++) {
        const res = await fetch(`${c.graphUrl}/v1.0/users/${encodeURIComponent(c.sender)}/sendMail`, {
          method: "POST",
          headers: { Authorization: `Bearer ${await getToken(c)}`, "Content-Type": "application/json" },
          body: payload,
          cache: "no-store",
          signal: AbortSignal.timeout(15_000),
        });
        if (res.ok) return { id: res.headers.get("request-id") };
        const body = (await res.json().catch(() => ({}))) as { error?: { code?: string; message?: string } };
        if (attempt < 3) {
          if (res.status === 401) { cached = null; continue; }
          const after = Number(res.headers.get("retry-after") ?? "2");
          if ((res.status === 429 || res.status === 503) && after <= (urgent ? 1 : 20)) { await wait(after * 1000); continue; }
        }
        throw new Error(sendProblem(c, res.status, body.error?.code ?? `HTTP ${res.status}`, body.error?.message ?? ""));
      }
    },
  };
}
