import { notFound, redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";

/** Reference link target. RLS decides whether the reader may see the document. */
export default async function DocumentLink({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { supabase, profile } = await requireUser();
  const [{ data: file }, { data: doc }] = await Promise.all([
    supabase.from("request_item_files").select("id, engagement_id, request_item_id").eq("id", id).maybeSingle(),
    supabase.from("engagement_documents").select("id, engagement_id").eq("id", id).maybeSingle(),
  ]);
  if (!file && !doc) notFound();
  if (profile.app_role !== "client") redirect(`/documents/${id}`);
  if (file) {
    /* A file rolled forward may come from an engagement this client user is not on. */
    const [{ data: own }, { data: carried }] = await Promise.all([
      supabase.from("request_items").select("id").eq("id", file.request_item_id).maybeSingle(),
      supabase.from("request_item_carried_files").select("engagement_id, request_item_id").eq("file_id", id).limit(1).maybeSingle(),
    ]);
    if (!own && carried) redirect(`/portal/${carried.engagement_id}?item=${carried.request_item_id}`);
  }
  redirect(file ? `/portal/${file.engagement_id}?item=${file.request_item_id}` : `/portal/${doc!.engagement_id}?tab=documents`);
}
