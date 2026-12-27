import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DocumentViewer, type Annotation } from "@/components/documents/document-viewer";
import { requireStaff } from "@/lib/auth";

export const metadata: Metadata = { title: "Document" };

export default async function DocumentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { supabase, profile } = await requireStaff();
  const [{ data: file }, { data: doc }] = await Promise.all([
    supabase.from("request_item_files").select("id, file_name, mime_type, engagement_id, version_no, uploaded_at, upload_state, request_item_id").eq("id", id).maybeSingle(),
    supabase.from("engagement_documents").select("id, file_name, mime_type, engagement_id, created_at, upload_state").eq("id", id).maybeSingle(),
  ]);
  const d = file ?? doc;
  if (!d || d.upload_state !== "stored") notFound();
  const col = file ? "file_id" : "document_id";
  const [{ data: item }, { data: eng }, { data: notes }, { data: canWrite }, { data: canManage }] = await Promise.all([
    file ? supabase.from("request_items").select("code, title").eq("id", file.request_item_id).maybeSingle() : Promise.resolve({ data: null }),
    supabase.from("engagements").select("code, name, locked_at, clients(name)").eq("id", d.engagement_id).maybeSingle(),
    supabase.from("document_annotations").select("*").eq(col, id).order("page").order("created_at"),
    supabase.rpc("can_annotate", { p_file: file ? id : null, p_document: file ? null : id, p_write: true }),
    supabase.rpc("can_manage_engagement", { p_engagement_id: d.engagement_id }),
  ]);
  const authors = [...new Set(((notes as Annotation[]) ?? []).map((n) => n.created_by))];
  const { data: people } = authors.length ? await supabase.from("profiles").select("id, full_name").in("id", authors) : { data: [] };
  const e = eng as unknown as { code: string; name: string; locked_at: string | null; clients: { name: string } | null } | null;
  return (
    <DocumentViewer
      id={id} column={col} src={`/api/${file ? "files" : "documents"}/${id}`} name={d.file_name} mime={d.mime_type ?? ""}
      context={[e?.clients?.name, e?.code, item ? `${item.code} ${item.title}` : "Additional document", file ? `version ${file.version_no}` : null].filter(Boolean).join(", ")}
      /* the engagement row is hidden when only a rolled-forward copy is visible */
      backHref={e ? (file ? `/engagements/${d.engagement_id}?item=${file.request_item_id}` : `/engagements/${d.engagement_id}?tab=documents`) : null}
      annotations={(notes as Annotation[]) ?? []} authors={Object.fromEntries(((people ?? []) as { id: string; full_name: string }[]).map((p) => [p.id, p.full_name]))}
      me={profile.id} canWrite={Boolean(canWrite) && !e?.locked_at} canManage={Boolean(canManage)}
    />
  );
}
