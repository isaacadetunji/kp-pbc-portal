"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Camera, Check, ImageUp, Loader2, Plus, RotateCcw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { clean, detectPage, fullFrame, jpegsToPdf, straighten, type JpegPage, type Pixels, type Quad } from "@/lib/scan";

type Page = JpegPage & { url: string };
type Shot = { px: Pixels; url: string; quad: Quad; found: boolean };
const MAX_SIDE = 3000;

/** Camera to PDF: take a photo, confirm the corners, repeat for more pages. */
export function ScanDialog({ onClose, onDone, defaultName }: { onClose: () => void; onDone: (file: File) => void; defaultName: string }) {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const [camera, setCamera] = useState<"starting" | "on" | "off">("starting");
  const [shot, setShot] = useState<Shot | null>(null);
  const [pages, setPages] = useState<Page[]>([]);
  const [tidy, setTidy] = useState(true);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState(defaultName);
  const capturing = !shot;

  const stop = useCallback(() => { stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null; }, []);
  useEffect(() => {
    if (!capturing) return;
    let live = true;
    setCamera("starting");
    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error("no camera");
        const s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: "environment" }, width: { ideal: 2560 }, height: { ideal: 1440 } } });
        if (!live) return s.getTracks().forEach((t) => t.stop());
        stream.current = s;
        if (video.current) { video.current.srcObject = s; await video.current.play().catch(() => undefined); }
        setCamera("on");
      } catch { if (live) setCamera("off"); }
    })();
    return () => { live = false; stop(); };
  }, [capturing, stop]);

  function take(source: CanvasImageSource, w: number, h: number) {
    const k = Math.min(1, MAX_SIDE / Math.max(w, h)), c = document.createElement("canvas");
    c.width = Math.round(w * k); c.height = Math.round(h * k);
    const g = c.getContext("2d", { willReadFrequently: true })!;
    g.drawImage(source, 0, 0, c.width, c.height);
    const px = g.getImageData(0, 0, c.width, c.height), quad = detectPage(px);
    setShot({ px, url: c.toDataURL("image/jpeg", 0.8), quad: quad ?? fullFrame(c.width, c.height), found: Boolean(quad) });
  }
  async function fromFile(f: File | undefined) {
    if (!f) return;
    try {
      const b = await createImageBitmap(f, { imageOrientation: "from-image" });
      take(b, b.width, b.height);
      b.close();
    } catch { toast.error("That photo could not be read. Try a JPG or PNG."); }
  }
  async function keep() {
    if (!shot) return;
    setBusy(true);
    await new Promise((r) => setTimeout(r, 30)); /* let the spinner paint */
    try {
      const flat = straighten(shot.px, shot.quad), out = tidy ? clean(flat) : flat, c = document.createElement("canvas");
      c.width = out.width; c.height = out.height;
      c.getContext("2d")!.putImageData(new ImageData(out.data as Uint8ClampedArray<ArrayBuffer>, out.width, out.height), 0, 0);
      const blob = await new Promise<Blob | null>((r) => c.toBlob(r, "image/jpeg", 0.85));
      if (!blob) throw new Error("no image");
      const bytes = new Uint8Array(await blob.arrayBuffer());
      setPages((p) => [...p, { bytes, width: out.width, height: out.height, url: URL.createObjectURL(blob) }]);
      setShot(null);
    } catch { toast.error("The page could not be processed. Take the photo again."); }
    setBusy(false);
  }
  function finish() {
    const pdf = jpegsToPdf(pages), base = name.trim().replace(/\.pdf$/i, "").replace(/[\\/:*?"<>|]+/g, " ").trim() || "Scan";
    pages.forEach((p) => URL.revokeObjectURL(p.url));
    onDone(new File([pdf as Uint8Array<ArrayBuffer>], `${base}.pdf`, { type: "application/pdf" }));
    onClose();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[94dvh] max-w-2xl overflow-y-auto">
        <DialogHeader><DialogTitle>{shot ? "Check the corners" : "Scan a document"}</DialogTitle>
          <DialogDescription>{shot ? (shot.found ? "The page was found. Drag a corner if it is off." : "Drag the corners onto the edges of the page.") : "Lay the page flat on a darker surface and fit all of it in view."}</DialogDescription></DialogHeader>

        {shot ? (
          <>
            <CornerEditor shot={shot} onChange={(quad) => setShot({ ...shot, quad })} />
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-[var(--primary)]" checked={tidy} onChange={(e) => setTidy(e.target.checked)} /> Sharpen and remove shadows</label>
            <DialogFooter><Button variant="ghost" onClick={() => setShot(null)} disabled={busy}><RotateCcw /> Retake</Button><Button onClick={keep} disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : <Check />} Use this page</Button></DialogFooter>
          </>
        ) : (
          <>
            <div className="relative grid h-[min(46dvh,26rem)] place-items-center overflow-hidden rounded-lg bg-[#0b1b2b] text-white">
              <video ref={video} playsInline muted className={camera === "on" ? "size-full object-contain" : "hidden"} />
              {camera === "starting" ? <p className="flex items-center gap-2 text-sm"><Loader2 className="size-4 animate-spin" /> Waiting for the camera. Allow access if your browser asks.</p> : null}
              {camera === "off" ? <p className="max-w-sm px-6 text-center text-sm">The camera is not available. Allow it in your browser settings, or take a photo and choose it below.</p> : null}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button onClick={() => video.current && take(video.current, video.current.videoWidth, video.current.videoHeight)} disabled={camera !== "on"}><Camera /> {pages.length ? "Capture next page" : "Capture"}</Button>
              <Button asChild variant="outline"><label className="cursor-pointer"><ImageUp /> Choose a photo<input type="file" accept="image/*" className="sr-only" onChange={(e) => { void fromFile(e.target.files?.[0]); e.target.value = ""; }} /></label></Button>
            </div>
            {pages.length ? (
              <>
                <ul className="flex gap-3 overflow-x-auto pb-1" aria-label="Scanned pages">
                  {pages.map((p, i) => (
                    <li key={p.url} className="relative shrink-0">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={p.url} alt={`Page ${i + 1}`} className="h-28 w-auto rounded border bg-white" />
                      <Button size="icon-sm" variant="outline" className="absolute top-1 right-1 size-7" onClick={() => { URL.revokeObjectURL(p.url); setPages(pages.filter((x) => x !== p)); }} aria-label={`Remove page ${i + 1}`}><Trash2 /></Button>
                      <span className="block pt-1 text-center text-xs text-muted-foreground">Page {i + 1}</span>
                    </li>
                  ))}
                </ul>
                <div className="space-y-1.5"><Label htmlFor="scan-name">File name</Label><Input id="scan-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} /></div>
              </>
            ) : null}
            <DialogFooter><Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={finish} disabled={!pages.length}><Plus /> Add {pages.length || ""} page{pages.length === 1 ? "" : "s"} as PDF</Button></DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

const NAMES = ["Top left", "Top right", "Bottom right", "Bottom left"];

function CornerEditor({ shot, onChange }: { shot: Shot; onChange: (q: Quad) => void }) {
  const box = useRef<SVGSVGElement>(null);
  const drag = useRef<number | null>(null);
  const { width: w, height: h } = shot.px, r = Math.max(w, h) / 60;
  const put = (i: number, x: number, y: number) => onChange(shot.quad.map((p, j) => (j === i ? { x: Math.min(w, Math.max(0, x)), y: Math.min(h, Math.max(0, y)) } : p)) as Quad);
  return (
    <svg ref={box} viewBox={`0 0 ${w} ${h}`} className="max-h-[50dvh] w-full touch-none rounded-lg bg-[#0b1b2b]" role="group" aria-label="Page corners"
      onPointerMove={(e) => { if (drag.current === null) return; const b = box.current!.getScreenCTM()!.inverse(), p = new DOMPoint(e.clientX, e.clientY).matrixTransform(b); put(drag.current, p.x, p.y); }}
      onPointerUp={() => (drag.current = null)} onPointerCancel={() => (drag.current = null)}>
      <image href={shot.url} width={w} height={h} />
      <polygon points={shot.quad.map((p) => `${p.x},${p.y}`).join(" ")} fill="rgb(24 156 216 / 0.18)" stroke="#189cd8" strokeWidth={r / 4} />
      {shot.quad.map((p, i) => (
        <circle key={i} cx={p.x} cy={p.y} r={r * 1.4} fill="rgb(255 255 255 / 0.9)" stroke="#0f77ad" strokeWidth={r / 2.5} className="cursor-move focus-visible:outline-none focus-visible:[stroke:#d08300]"
          tabIndex={0} role="button" aria-label={`${NAMES[i]} corner. Use the arrow keys to move it.`}
          onPointerDown={(e) => { drag.current = i; box.current!.setPointerCapture(e.pointerId); }}
          onKeyDown={(e) => { const d = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, [number, number]>)[e.key]; if (d) { e.preventDefault(); put(i, p.x + d[0] * r / 2, p.y + d[1] * r / 2); } }} />
      ))}
    </svg>
  );
}
