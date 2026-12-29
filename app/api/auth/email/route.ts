import { NextResponse, type NextRequest } from "next/server";
import { emailBrand, getEmailProvider } from "@/lib/email";
import { authEmails, verifyHook, type AuthEmailPayload } from "@/lib/email/auth-hook";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const fail = (status: number, message: string) => NextResponse.json({ error: { http_code: status, message } }, { status });

/** Supabase Auth > Hooks > Send Email. Signed with SEND_EMAIL_HOOK_SECRET. */
export async function POST(request: NextRequest) {
  const secret = process.env.SEND_EMAIL_HOOK_SECRET;
  if (!secret) return fail(503, "SEND_EMAIL_HOOK_SECRET is not configured");
  const body = await request.text();
  if (!verifyHook(secret, request.headers, body)) return fail(401, "Invalid signature");
  try {
    const payload = JSON.parse(body) as AuthEmailPayload;
    const provider = getEmailProvider();
    for (const msg of authEmails(payload, await emailBrand())) await provider.send(msg);
    return NextResponse.json({});
  } catch (e) {
    /* The detail is for the server log: Supabase shows this answer to whoever asked for the link. */
    console.error("[auth:email]", e instanceof Error ? e.message : e);
    return fail(500, "The e-mail could not be sent. Please try again shortly.");
  }
}
