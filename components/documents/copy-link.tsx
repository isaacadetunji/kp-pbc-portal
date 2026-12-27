"use client";
import { toast } from "sonner";
import { Link2 } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Reference link for working papers. It opens only for signed-in people who may see the document. */
export function CopyLink({ id, name }: { id: string; name: string }) {
  async function copy() {
    const url = `${window.location.origin}/d/${id}`;
    try { await navigator.clipboard.writeText(url); toast.success("Reference link copied. Paste it into your working paper."); }
    catch { window.prompt("Copy this reference link", url); }
  }
  return <Button type="button" variant="ghost" size="icon-sm" onClick={copy} title="Copy reference link" aria-label={`Copy reference link to ${name}`}><Link2 /></Button>;
}
