"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { ArrowLeft, Download, Highlighter, Loader2, MousePointer2, PenLine, RotateCcw, StickyNote, Tag, Trash2, Undo2, ZoomIn, ZoomOut } from "lucide-react";
import { CopyLink } from "@/components/documents/copy-link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { createClient } from "@/lib/supabase/client";
import { fmtDateTime } from "@/lib/dates";
import { cn, friendlyError } from "@/lib/utils";

type Kind = "highlight" | "pen" | "note" | "tag";
type Color = "amber" | "blue" | "green" | "red";
/** Positions are fractions of the page, so marks stay put at any zoom. */
interface Shape { x?: number; y?: number; w?: number; h?: number; points?: [number, number][] }
export interface Annotation { id: string; page: number; kind: Kind; shape: Shape; body: string | null; color: Color; created_by: string; created_at: string; removed_at: string | null }

const COLORS: Record<Color, string> = { amber: "#d08300", blue: "#0f77ad", green: "#18804f", red: "#b3261e" };
const TOOLS: { key: Kind | "select"; label: string; icon: typeof Tag }[] = [
  { key: "select", label: "Read", icon: MousePointer2 }, { key: "tag", label: "Reference tag", icon: Tag }, { key: "note", label: "Note", icon: StickyNote },
  { key: "highlight", label: "Highlight", icon: Highlighter }, { key: "pen", label: "Pen", icon: PenLine },
];
const KIND_LABEL: Record<Kind, string> = { highlight: "Highlight", pen: "Pen mark", note: "Note", tag: "Reference tag" };

export function DocumentViewer({ id, column, src, name, mime, context, backHref, annotations, authors, me, canWrite, canManage }: {
  id: string; column: "file_id" | "document_id"; src: string; name: string; mime: string; context: string; backHref: string | null; annotations: Annotation[];
  authors: Record<string, string>; me: string; canWrite: boolean; canManage: boolean;
}) {
  const router = useRouter();
  const isPdf = /pdf/i.test(mime) || /\.pdf$/i.test(name), isImage = /^image\/(png|jpe?g|gif|webp)$/i.test(mime);
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [failed, setFailed] = useState(false);
  const [layer, setLayer] = useState(true);
  const [tool, setTool] = useState<Kind | "select">("select");
  const [color, setColor] = useState<Color>("amber");
  const [zoom, setZoom] = useState(1);
  const [draft, setDraft] = useState<{ page: number; kind: "note" | "tag"; shape: Shape } | null>(null);
  const [text, setText] = useState("");
  const [focus, setFocus] = useState<string | null>(null);
  const live = useMemo(() => annotations.filter((a) => !a.removed_at), [annotations]);
  const removable = live.filter((a) => canManage || a.created_by === me);
  /* the last batch taken off together, so one press brings it back */
  const lastRemoved = useMemo(() => {
    const gone = annotations.filter((a) => a.removed_at && (canManage || a.created_by === me));
    const at = gone.map((a) => a.removed_at!).sort().at(-1);
    return gone.filter((a) => a.removed_at === at);
  }, [annotations, canManage, me]);

  useEffect(() => {
    if (!isPdf) return;
    let doc: PDFDocumentProxy | null = null, off = false;
    (async () => {
      try {
        const lib = await import("pdfjs-dist/legacy/build/pdf.mjs");
        lib.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url).toString();
        const task = lib.getDocument({ url: `${src}?inline=1` });
        doc = (await task.promise) as unknown as PDFDocumentProxy;
        if (!off) setPdf(doc);
      } catch (e) { console.error(e); if (!off) setFailed(true); }
    })();
    return () => { off = true; void doc?.cleanup(); };
  }, [isPdf, src]);

  const add = useCallback(async (page: number, kind: Kind, shape: Shape, body: string | null) => {
    const { error } = await createClient().from("document_annotations").insert({ [column]: id, page, kind, shape, body, color, created_by: me, engagement_id: id });
    if (error) { toast.error(friendlyError(error)); return false; }
    router.refresh();
    return true;
  }, [column, id, color, me, router]);

  async function setRemoved(ids: string[], removed: boolean, done: string) {
    const { data, error } = await createClient().rpc("set_annotations_removed", { p_ids: ids, p_removed: removed });
    if (error) return toast.error(friendlyError(error));
    if (!data) return toast.error("Those marks could not be changed.");
    toast.success(done);
    router.refresh();
  }
  const onMark = (page: number, kind: Kind, shape: Shape) => {
    if (kind === "note" || kind === "tag") { setDraft({ page, kind, shape }); setText(""); } else void add(page, kind, shape, null);
  };
  const pageProps = (page: number) => ({ page, tool: layer && canWrite ? tool : "select" as const, color, marks: layer ? live.filter((a) => a.page === page) : [], draft: draft?.page === page ? draft.shape : null, focus, onMark });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 basis-full sm:flex-1 sm:basis-0">
          {backHref ? <Link href={backHref} className="inline-flex items-center gap-1 text-[13px] font-medium text-muted-foreground hover:text-primary"><ArrowLeft className="size-4" aria-hidden /> Back to the request</Link> : null}
          <h1 className="truncate text-xl font-bold">{name}</h1>
          <p className="truncate text-sm text-muted-foreground">{context}</p>
        </div>
        <CopyLink id={id} name={name} />
        <Button asChild variant="outline"><a href={src}><Download /> Download original</a></Button>
      </div>

      {isPdf || isImage ? (
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_19rem]">
          <div className="min-w-0 rounded-xl border bg-muted">
            <div className="sticky top-14 z-10 flex flex-wrap items-center gap-2 rounded-t-xl border-b bg-card px-3 py-2">
              <div className="inline-flex rounded-lg border bg-muted/70 p-[3px]" role="group" aria-label="Which version">
                {[true, false].map((on) => <button key={String(on)} aria-pressed={layer === on} onClick={() => setLayer(on)} className={cn("rounded-md px-3 py-1 text-sm font-medium", layer === on ? "bg-card shadow-sm" : "text-muted-foreground hover:text-foreground")}>{on ? "Annotated" : "Original"}</button>)}
              </div>
              {canWrite && layer ? (
                <>
                  <div className="flex gap-1" role="group" aria-label="Tools">{TOOLS.map((t) => <Button key={t.key} size="icon-sm" variant={tool === t.key ? "default" : "ghost"} aria-pressed={tool === t.key} onClick={() => setTool(t.key)} title={t.label} aria-label={t.label}><t.icon /></Button>)}</div>
                  <div className="flex gap-1.5" role="group" aria-label="Colour">{(Object.keys(COLORS) as Color[]).map((c) => <button key={c} aria-label={c} aria-pressed={color === c} onClick={() => setColor(c)} className={cn("size-5 rounded-full ring-offset-2 ring-offset-card focus-visible:ring-2 focus-visible:ring-ring", color === c && "ring-2 ring-foreground")} style={{ background: COLORS[c] }} />)}</div>
                </>
              ) : null}
              <div className="ml-auto flex items-center gap-1">
                <Button size="icon-sm" variant="ghost" onClick={() => setZoom((z) => Math.max(0.5, z - 0.25))} aria-label="Zoom out"><ZoomOut /></Button>
                <span className="w-11 text-center text-xs tabular">{Math.round(zoom * 100)}%</span>
                <Button size="icon-sm" variant="ghost" onClick={() => setZoom((z) => Math.min(3, z + 0.25))} aria-label="Zoom in"><ZoomIn /></Button>
              </div>
            </div>
            <div className="space-y-4 overflow-x-auto p-4">
              {failed ? <p className="p-8 text-center text-sm text-muted-foreground">This file could not be shown here. Download it to open it.</p>
                : isImage ? <PageFrame {...pageProps(1)} zoom={zoom}>{/* eslint-disable-next-line @next/next/no-img-element */}<img src={`${src}?inline=1`} alt={name} className="block w-full bg-white" /></PageFrame>
                  : pdf ? Array.from({ length: pdf.numPages }, (_, i) => <PdfPage key={i} pdf={pdf} zoom={zoom} {...pageProps(i + 1)} />)
                    : <p className="flex items-center justify-center gap-2 p-10 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Opening the document</p>}
            </div>
          </div>

          <aside className="space-y-4 rounded-xl border bg-card p-4 lg:sticky lg:top-18" aria-label="Annotations">
            {draft ? (
              <form className="space-y-2 rounded-lg border border-primary/30 bg-accent/50 p-3" onSubmit={async (e) => { e.preventDefault(); if (await add(draft.page, draft.kind, draft.shape, text.trim())) setDraft(null); }}>
                <label htmlFor="an-text" className="text-sm font-semibold">{draft.kind === "tag" ? "Working paper reference" : "Note"}, page {draft.page}</label>
                {draft.kind === "tag" ? <Input id="an-text" autoFocus required maxLength={30} value={text} onChange={(e) => setText(e.target.value)} placeholder="For example B2.1/4" /> : <Textarea id="an-text" autoFocus required maxLength={2000} rows={4} value={text} onChange={(e) => setText(e.target.value)} />}
                <div className="flex gap-2"><Button size="sm" type="submit">Save</Button><Button size="sm" type="button" variant="ghost" onClick={() => setDraft(null)}>Cancel</Button></div>
              </form>
            ) : null}
            <div className="flex items-baseline justify-between"><h2 className="text-sm font-semibold">Annotations</h2><span className="text-xs text-muted-foreground">{live.length}</span></div>
            {live.length === 0 ? <p className="text-sm text-muted-foreground">{canWrite ? "Pick a tool, then click or drag on the page. The original file never changes, and clients cannot see your marks." : "No annotations on this document."}</p> : (
              <ul className="max-h-[50dvh] space-y-1 overflow-y-auto">
                {live.map((a) => (
                  <li key={a.id} className={cn("flex items-start gap-2 rounded-lg p-2 text-sm", focus === a.id && "bg-accent")}>
                    <span className="mt-1 size-2.5 shrink-0 rounded-full" style={{ background: COLORS[a.color] }} aria-hidden />
                    <button className="min-w-0 flex-1 text-left" onClick={() => { setLayer(true); setFocus(a.id); document.getElementById(`page-${a.page}`)?.scrollIntoView({ behavior: "smooth", block: "start" }); }}>
                      <span className="block font-medium break-words whitespace-pre-wrap">{a.body ?? KIND_LABEL[a.kind]}</span>
                      <span className="block text-xs text-muted-foreground">Page {a.page}, {authors[a.created_by] ?? "Staff"}, {fmtDateTime(a.created_at)}</span>
                    </button>
                    {canWrite && (canManage || a.created_by === me) ? <Button size="icon-sm" variant="ghost" onClick={() => setRemoved([a.id], true, "Annotation removed")} aria-label={`Remove ${a.body ?? KIND_LABEL[a.kind]}`}><Trash2 /></Button> : null}
                  </li>
                ))}
              </ul>
            )}
            {canWrite && (removable.length || lastRemoved.length) ? (
              <div className="flex flex-wrap gap-2 border-t pt-3">
                {removable.length ? <Button size="sm" variant="outline" onClick={() => setRemoved(removable.map((a) => a.id), true, "Back to the original. You can restore the marks.")}><RotateCcw /> Revert to original</Button> : null}
                {lastRemoved.length ? <Button size="sm" variant="ghost" onClick={() => setRemoved(lastRemoved.map((a) => a.id), false, "Annotations restored")}><Undo2 /> Restore {lastRemoved.length}</Button> : null}
              </div>
            ) : null}
          </aside>
        </div>
      ) : <div className="rounded-xl border border-dashed bg-card p-10 text-center text-sm text-muted-foreground">This type of file opens in its own program. Download it to view it.</div>}
    </div>
  );
}

interface FrameProps { page: number; tool: Kind | "select"; color: Color; marks: Annotation[]; draft: Shape | null; focus: string | null; onMark: (page: number, kind: Kind, shape: Shape) => void }

function PageFrame({ children, zoom, page, tool, color, marks, draft, focus, onMark, ratio }: FrameProps & { children: React.ReactNode; zoom: number; ratio?: number }) {
  const box = useRef<HTMLDivElement>(null);
  const [path, setPath] = useState<[number, number][] | null>(null);
  const at = (e: React.PointerEvent): [number, number] => { const b = box.current!.getBoundingClientRect(); const c = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 1e4) / 1e4; return [c((e.clientX - b.left) / b.width), c((e.clientY - b.top) / b.height)]; };
  function down(e: React.PointerEvent) {
    if (tool === "select" || e.button) return;
    e.preventDefault();
    const [x, y] = at(e);
    if (tool === "note" || tool === "tag") return onMark(page, tool, { x, y });
    e.currentTarget.setPointerCapture(e.pointerId);
    setPath([[x, y]]);
  }
  function up() {
    if (!path) return;
    const a = path[0]!, b = path.at(-1)!;
    if (tool === "highlight") {
      const w = Math.abs(a[0] - b[0]), h = Math.abs(a[1] - b[1]);
      if (w > 0.005 && h > 0.003) onMark(page, "highlight", { x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), w, h });
    } else if (tool === "pen" && path.length > 2) {
      const step = Math.max(1, Math.ceil(path.length / 400));
      onMark(page, "pen", { points: path.filter((_, i) => i % step === 0 || i === path.length - 1) });
    }
    setPath(null);
  }
  const line = (p: [number, number][]) => p.map(([x, y]) => `${x * 1000},${y * 1000}`).join(" ");
  const drawn = path && path.length > 1 ? path : null;
  return (
    <div id={`page-${page}`} ref={box} className={cn("relative mx-auto scroll-mt-32 bg-white shadow-sm", tool !== "select" && "touch-none cursor-crosshair")} style={{ width: `${zoom * 100}%`, maxWidth: `${zoom * 900}px`, aspectRatio: ratio }}
      onPointerDown={down} onPointerMove={(e) => { if (path) { const p = at(e); setPath((s) => (s ? [...s, p] : s)); } }} onPointerUp={up} onPointerCancel={() => setPath(null)} data-page={page}>
      {children}
      <svg viewBox="0 0 1000 1000" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 size-full" aria-hidden>
        {marks.map((m) => m.kind === "highlight" ? <rect key={m.id} x={m.shape.x! * 1000} y={m.shape.y! * 1000} width={m.shape.w! * 1000} height={m.shape.h! * 1000} fill={COLORS[m.color]} opacity={focus === m.id ? 0.45 : 0.28} />
          : m.kind === "pen" ? <polyline key={m.id} points={line(m.shape.points ?? [])} fill="none" stroke={COLORS[m.color]} strokeWidth={focus === m.id ? 4 : 2.5} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" /> : null)}
        {drawn && tool === "pen" ? <polyline points={line(drawn)} fill="none" stroke={COLORS[color]} strokeWidth={2.5} vectorEffect="non-scaling-stroke" /> : null}
        {drawn && tool === "highlight" ? <rect x={Math.min(drawn[0]![0], drawn.at(-1)![0]) * 1000} y={Math.min(drawn[0]![1], drawn.at(-1)![1]) * 1000} width={Math.abs(drawn[0]![0] - drawn.at(-1)![0]) * 1000} height={Math.abs(drawn[0]![1] - drawn.at(-1)![1]) * 1000} fill={COLORS[color]} opacity={0.28} /> : null}
      </svg>
      {marks.filter((m) => m.kind === "tag" || m.kind === "note").map((m) => (
        <span key={m.id} title={m.body ?? ""} className={cn("absolute max-w-44 -translate-y-1/2 rounded-[3px] px-1.5 py-0.5 text-[11px] leading-4 font-semibold text-white shadow", m.kind === "note" && "line-clamp-2 font-medium", focus === m.id && "ring-2 ring-foreground")}
          style={{ left: `${Math.min(0.92, m.shape.x!) * 100}%`, top: `${m.shape.y! * 100}%`, background: COLORS[m.color] }}>{m.body}</span>
      ))}
      {draft ? <span className="absolute size-3 -translate-x-1/2 -translate-y-1/2 animate-pulse rounded-full bg-primary ring-2 ring-white" style={{ left: `${draft.x! * 100}%`, top: `${draft.y! * 100}%` }} /> : null}
    </div>
  );
}

/** Draws a page when it comes near the screen, sharp at the current zoom. */
function PdfPage({ pdf, zoom, ...frame }: FrameProps & { pdf: PDFDocumentProxy; zoom: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [ratio, setRatio] = useState(595 / 842);
  const [near, setNear] = useState(frame.page <= 2);
  useEffect(() => {
    if (near || !canvas.current) return;
    const o = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) setNear(true); }, { rootMargin: "800px" });
    o.observe(canvas.current);
    return () => o.disconnect();
  }, [near]);
  useEffect(() => {
    if (!near) return;
    let task: { cancel: () => void; promise: Promise<unknown> } | null = null, off = false;
    (async () => {
      const page = await pdf.getPage(frame.page), base = page.getViewport({ scale: 1 }), c = canvas.current;
      if (off || !c) return;
      setRatio(base.width / base.height);
      const width = Math.min(2600, (c.parentElement!.clientWidth || 800) * Math.min(2, window.devicePixelRatio || 1)), viewport = page.getViewport({ scale: width / base.width });
      c.width = Math.floor(viewport.width); c.height = Math.floor(viewport.height);
      task = page.render({ canvas: c, canvasContext: c.getContext("2d")!, viewport });
      await task.promise.catch(() => undefined);
    })();
    return () => { off = true; task?.cancel(); };
  }, [near, pdf, frame.page, zoom]);
  return <PageFrame {...frame} zoom={zoom} ratio={ratio}><canvas ref={canvas} className="block size-full" aria-label={`Page ${frame.page}`} role="img" /></PageFrame>;
}
