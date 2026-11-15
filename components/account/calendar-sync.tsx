"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { CalendarClock, Copy, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { resetMyCalendarToken } from "@/lib/actions/calendar";

/**
 * "Calendar sync" card. Builds the subscription link client-side from the
 * origin + the user's token, so the same component works on any host. The token
 * is secret: anyone with the link sees this person's engagement dates.
 */
export function CalendarSync({ token: initialToken }: { token: string }) {
  const [token, setToken] = useState(initialToken);
  const [origin, setOrigin] = useState("");
  const [resetting, setResetting] = useState(false);

  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);

  const httpsUrl = origin ? `${origin}/api/calendar/${token}.ics` : "";
  const webcalUrl = httpsUrl.replace(/^https?:/, "webcal:");

  async function copy() {
    try {
      await navigator.clipboard.writeText(httpsUrl);
      toast.success("Link copied");
    } catch {
      toast.error("Could not copy — select the link and copy it manually.");
    }
  }

  async function reset() {
    if (!confirm("Reset your calendar link? The current link stops working everywhere it's subscribed, and you'll need to re-add the new one.")) return;
    setResetting(true);
    const res = await resetMyCalendarToken();
    setResetting(false);
    if (!res.ok) return toast.error(res.error);
    setToken(res.data.token);
    toast.success("New link generated — the old one no longer works.");
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <CalendarClock className="size-4" /> Calendar sync
        </CardTitle>
        <CardDescription>
          Subscribe to your engagement dates in Outlook (or Apple / Google Calendar). It refreshes automatically.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-2">
          <div className="flex gap-2">
            <Input readOnly value={httpsUrl} aria-label="Calendar subscription link" onFocus={(e) => e.currentTarget.select()} />
            <Button type="button" variant="outline" onClick={copy} disabled={!httpsUrl}>
              <Copy className="size-4" /> Copy
            </Button>
          </div>
          <Button asChild variant="default" disabled={!webcalUrl}>
            <a href={webcalUrl || undefined}>Add to Outlook</a>
          </Button>
        </div>

        <div className="space-y-1 text-sm text-muted-foreground">
          <p>
            <span className="font-medium text-foreground">Outlook on the web:</span> Settings → Calendar → &ldquo;Add calendar&rdquo; →
            &ldquo;Subscribe from web&rdquo; → paste the link.
          </p>
          <p>
            <span className="font-medium text-foreground">Outlook desktop:</span> &ldquo;Add calendar&rdquo; → &ldquo;From Internet&rdquo; →
            paste the link.
          </p>
          <p>It refreshes on its own every few hours — Outlook controls the exact timing. Apple and Google Calendar accept the same link.</p>
        </div>

        <p className="rounded-md bg-muted px-3 py-2 text-xs text-muted-foreground">
          Private to you — anyone with this link can see your engagement dates. Don&apos;t share it.
        </p>

        <div className="border-t pt-4">
          <Button type="button" variant="outline" onClick={reset} disabled={resetting}>
            <RotateCcw className="size-4" /> Reset link
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
