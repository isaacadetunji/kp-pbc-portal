import type { Metadata } from "next";
import { AuthShell } from "@/components/auth-shell";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "Continue", referrer: "no-referrer", robots: { index: false } };

const TEXT: Record<string, { title: string; subtitle: string; button: string }> = {
  invite: { title: "Accept your invitation", subtitle: "Continue to choose a password for your account.", button: "Accept invitation" },
  signup: { title: "Accept your invitation", subtitle: "Continue to choose a password for your account.", button: "Accept invitation" },
  recovery: { title: "Reset your password", subtitle: "Continue to choose a new password.", button: "Choose a new password" },
  email_change: { title: "Confirm your new address", subtitle: "Continue to finish the change.", button: "Confirm the change" },
};

/** Where e-mailed links open. Nothing is used up until the button is pressed. */
export default async function ContinuePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const q = await searchParams;
  const one = (k: string) => (typeof q[k] === "string" ? q[k] : "");
  const t = TEXT[one("type")] ?? { title: "Sign in", subtitle: "Continue to open the portal.", button: "Sign in" };
  return (
    <AuthShell title={t.title} subtitle={t.subtitle}>
      <form method="post" action="/auth/confirm">
        {["token_hash", "type", "next"].map((k) => <input key={k} type="hidden" name={k} value={one(k)} />)}
        <Button type="submit" className="w-full">{t.button}</Button>
      </form>
    </AuthShell>
  );
}
