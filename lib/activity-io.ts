import "server-only";
import ExcelJS from "exceljs";
import Papa from "papaparse";
import { JOB_PHASE, JOB_PHASE_ORDER, type ActivityTemplate, type JobPhase } from "@/lib/jobs";

/** Columns of the activity list workbook. The download and the upload use the same layout. */
const COLUMNS = ["Phase", "Code", "Activity", "Hours", "Team lead review", "Manager review", "EQCR review", "Partner review"] as const;
const PREFIX: Record<JobPhase, string> = { planning: "PLN", execution: "EXE", finalisation: "FIN" };
export type ActivityRow = Pick<ActivityTemplate, "phase" | "code" | "title" | "default_hours" | "review_lead" | "review_manager" | "review_eqcr" | "review_partner" | "sort_order">;

const key = (h: string) => {
  const k = h.replace(/^\uFEFF/, "").toLowerCase().replace(/[^a-z]+/g, "").replace(/review$/, "");
  return ({ title: "activity", description: "activity", budgethours: "hours", defaulthours: "hours", lead: "teamlead" } as Record<string, string>)[k] ?? k;
};

async function table(name: string, buf: ArrayBuffer): Promise<Record<string, string>[]> {
  if (/\.csv$/i.test(name)) return Papa.parse<Record<string, string>>(new TextDecoder().decode(buf), { header: true, skipEmptyLines: "greedy", transformHeader: key }).data;
  if (!/\.xlsx$/i.test(name)) throw new Error("Upload an .xlsx or .csv file");
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf);
  const ws = wb.worksheets[0], heads: string[] = [], out: Record<string, string>[] = [];
  ws?.eachRow({ includeEmpty: true }, (row, n) => {
    if (n === 1) { row.eachCell((c, i) => { heads[i] = key(String(c.text ?? "")); }); return; }
    const r: Record<string, string> = {};
    heads.forEach((h, i) => { if (h) r[h] = String(row.getCell(i).text ?? "").trim(); });
    out.push(r);
  });
  return out;
}

/** Reads the list. Any problem is reported with its row, and the caller then changes nothing. */
export async function parseActivities(name: string, buf: ArrayBuffer): Promise<{ rows: ActivityRow[]; problems: string[] }> {
  const raw = await table(name, buf), problems: string[] = [], rows: ActivityRow[] = [], used = new Set<string>();
  const clean = raw.map((r, i) => ({ r, n: i + 2, code: (r.code ?? "").trim().toUpperCase() })).filter(({ r }) => Object.values(r).some((v) => String(v ?? "").trim()));
  const reserved = new Set(clean.map((x) => x.code).filter(Boolean));
  const yes = (v: string | undefined, n: number, label: string) => {
    const s = (v ?? "").trim();
    if (/^(y|yes|true|1|x)$/i.test(s)) return true;
    if (s && !/^(n|no|false|0)$/i.test(s)) problems.push(`Row ${n}: ${label} must be yes or no`);
    return false;
  };
  for (const { r, n, code: given } of clean) {
    const p = (r.phase ?? "").trim().toLowerCase().replace("finalization", "finalisation");
    const phase = JOB_PHASE_ORDER.find((x) => x === p || JOB_PHASE[x].toLowerCase() === p);
    if (!phase) { problems.push(`Row ${n}: Phase must be ${JOB_PHASE_ORDER.map((x) => JOB_PHASE[x]).join(", ")}`); continue; }
    let code = given;
    for (let k = 1; !code; k++) { const c = `${PREFIX[phase]}-${String(k).padStart(2, "0")}`; if (!reserved.has(c)) { code = c; reserved.add(c); } }
    if (!/^[A-Z0-9]{2,6}-[0-9]{1,3}$/.test(code)) problems.push(`Row ${n}: Code "${code}" should look like PLN-01`);
    if (used.has(code)) problems.push(`Row ${n}: Code ${code} is used twice`);
    used.add(code);
    const title = (r.activity ?? "").trim(), hours = (r.hours ?? "").trim() ? Number(r.hours) : null;
    if (title.length < 3 || title.length > 200) problems.push(`Row ${n}: Activity must be 3 to 200 characters`);
    if (hours !== null && !(hours > 0 && hours < 10000)) problems.push(`Row ${n}: Hours must be a number above 0`);
    const row = {
      phase, code, title, default_hours: hours, sort_order: (rows.length + 1) * 10,
      review_lead: yes(r.teamlead, n, "Team lead review"), review_manager: yes(r.manager, n, "Manager review"),
      review_eqcr: yes(r.eqcr, n, "EQCR review"), review_partner: yes(r.partner, n, "Partner review"),
    };
    if (!row.review_lead && !row.review_manager && !row.review_eqcr && !row.review_partner) problems.push(`Row ${n}: Choose at least one review level`);
    rows.push(row);
  }
  if (!clean.length) problems.push("The file has no activities");
  return { rows, problems };
}

export async function activitiesToXlsx(rows: ActivityTemplate[]): Promise<ArrayBuffer> {
  const wb = new ExcelJS.Workbook(), ws = wb.addWorksheet("Activities"), yn = (v: boolean) => (v ? "yes" : "no");
  ws.columns = COLUMNS.map((c, i) => ({ header: c, width: [14, 10, 70, 9, 18, 16, 14, 16][i] }));
  rows.forEach((r) => ws.addRow([JOB_PHASE[r.phase], r.code, r.title, r.default_hours === null ? null : Number(r.default_hours), yn(r.review_lead), yn(r.review_manager), yn(r.review_eqcr), yn(r.review_partner)]));
  ws.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0F77AD" } };
  ws.views = [{ state: "frozen", ySplit: 1 }];
  ws.getColumn(3).alignment = { wrapText: true, vertical: "top" };
  return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
}
