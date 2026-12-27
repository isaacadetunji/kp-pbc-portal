"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2, MessageSquare, MessageSquarePlus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { fmtDateTime, fromNow } from "@/lib/dates";
import { createClient } from "@/lib/supabase/client";
import { cn, friendlyError, initials } from "@/lib/utils";

export interface Comment { id: string; engagement_id: string; author_id: string | null; author: string; body: string; created_at: string }

/** An icon that shows whether an engagement has comments. Rest on it to read the latest; click to open them all. */
export function CommentButton({ engagementId, title, comments, userId, readOnly }: { engagementId: string; title: string; comments: Comment[]; userId: string; readOnly?: boolean }) {
  const [open, setOpen] = useState(false);
  const n = comments.length, last = comments[0];
  const text = last ? `${last.author}, ${fromNow(last.created_at)}\n${last.body.length > 220 ? `${last.body.slice(0, 220).trimEnd()}...` : last.body}${n > 1 ? `\n\n${n - 1} more. Click to read.` : ""}` : readOnly ? "No comments" : "Add a comment";
  return (
    <>
      <button type="button" data-tip={text} aria-label={n ? `${n} comment${n === 1 ? "" : "s"} on ${title}` : `Add a comment on ${title}`} onClick={(e) => { e.stopPropagation(); setOpen(true); }}
        className={cn("inline-flex h-8 min-w-8 items-center justify-center gap-1 rounded-md px-1.5 text-xs font-semibold tabular transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none", n ? "bg-accent text-accent-foreground hover:bg-primary hover:text-primary-foreground" : "text-subtle-foreground hover:bg-muted hover:text-foreground")}>
        {n ? <MessageSquare className="size-4" aria-hidden /> : <MessageSquarePlus className="size-4" aria-hidden />}{n || null}
      </button>
      {/* the row behind opens on click, so clicks inside the window must not reach it */}
      {open ? <span onClick={(e) => e.stopPropagation()}><CommentDialog engagementId={engagementId} title={title} comments={comments} userId={userId} readOnly={readOnly} onClose={() => setOpen(false)} /></span> : null}
    </>
  );
}

function CommentDialog({ engagementId, title, comments, userId, readOnly, onClose }: { engagementId: string; title: string; comments: Comment[]; userId: string; readOnly?: boolean; onClose: () => void }) {
  const router = useRouter();
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (!body.trim()) return;
    setBusy(true);
    const { error } = await createClient().from("engagement_comments").insert({ engagement_id: engagementId, body: body.trim() });
    setBusy(false);
    if (error) return toast.error(friendlyError(error));
    setBody("");
    toast.success("Comment added");
    router.refresh();
  }
  async function remove(id: string) {
    if (!confirm("Delete this comment?")) return;
    const { error } = await createClient().from("engagement_comments").delete().eq("id", id);
    if (error) return toast.error(friendlyError(error));
    router.refresh();
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-xl">
        <DialogHeader><DialogTitle>Comments</DialogTitle><DialogDescription>{title}. Seen by the firm only, never by the client.</DialogDescription></DialogHeader>
        {comments.length ? (
          <ul className="max-h-[45dvh] space-y-4 overflow-y-auto pr-1">
            {comments.map((c) => (
              <li key={c.id} className="flex gap-3 text-sm">
                <span className="grid size-8 shrink-0 place-items-center rounded-full bg-primary text-[11px] font-semibold text-primary-foreground" aria-hidden>{initials(c.author)}</span>
                <div className="min-w-0 flex-1">
                  <p className="text-xs text-muted-foreground"><span className="font-semibold text-foreground">{c.author}</span>, <time dateTime={c.created_at}>{fmtDateTime(c.created_at)}</time></p>
                  <p className="mt-0.5 break-words whitespace-pre-wrap">{c.body}</p>
                </div>
                {c.author_id === userId && !readOnly ? <Button size="icon-sm" variant="ghost" aria-label="Delete this comment" onClick={() => remove(c.id)}><Trash2 /></Button> : null}
              </li>
            ))}
          </ul>
        ) : <p className="rounded-lg border border-dashed p-5 text-center text-sm text-muted-foreground">No comments yet.</p>}
        {readOnly ? <p className="text-sm text-muted-foreground">This engagement is locked, so no comments can be added.</p> : (
          <form onSubmit={add} className="space-y-3">
            <Textarea aria-label="New comment" autoFocus rows={3} maxLength={4000} value={body} onChange={(e) => setBody(e.target.value)} placeholder="What should the team know about this engagement?" />
            <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Close</Button><Button type="submit" disabled={busy || !body.trim()}>{busy ? <Loader2 className="animate-spin" /> : null} Add comment</Button></div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
