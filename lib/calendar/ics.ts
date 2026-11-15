/**
 * Pure, dependency-free iCalendar (RFC 5545) builder. No server imports — safe
 * to unit test and to import from anywhere.
 *
 * All events are all-day (VALUE=DATE). Per RFC 5545, an all-day DTEND is
 * EXCLUSIVE, so a one-day event spanning yyyymmdd has DTEND of the next day.
 */

export type CalEntry = {
  uid: string;
  summary: string;
  description?: string;
  startsOn: string; // yyyy-mm-dd
  endsOn?: string | null; // yyyy-mm-dd (inclusive last day) or null
  kind?: string;
};

/** Escape TEXT per RFC 5545 §3.3.11: backslash, semicolon, comma and newline. */
export function escapeText(s: string): string {
  return s
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r\n|\r|\n/g, "\\n");
}

/**
 * Fold a content line to <=75 OCTETS per RFC 5545 §3.1 using CRLF + a single
 * leading space on each continuation. Folding is byte-aware (UTF-8), never
 * splitting a multi-byte character across a fold.
 */
export function fold(line: string): string {
  const bytesOf = (s: string) => Buffer.byteLength(s, "utf8");
  if (bytesOf(line) <= 75) return line;

  const out: string[] = [];
  let cur = "";
  let curBytes = 0;
  let first = true;
  // First line budget 75 octets; continuation lines 74 (the leading space is 1).
  for (const ch of line) {
    const limit = first ? 75 : 74;
    const chBytes = bytesOf(ch);
    if (curBytes + chBytes > limit) {
      out.push(cur);
      first = false;
      cur = "";
      curBytes = 0;
    }
    cur += ch;
    curBytes += chBytes;
  }
  out.push(cur);
  return out.map((l, i) => (i === 0 ? l : ` ${l}`)).join("\r\n");
}

/** 'yyyy-mm-dd' -> 'yyyymmdd'. */
export function dateCompact(d: string): string {
  return d.replace(/-/g, "");
}

/** All-day exclusive end: add one day to a 'yyyy-mm-dd' and return 'yyyymmdd'. */
export function addDay(d: string): string {
  const [y, m, day] = d.split("-").map(Number);
  const dt = new Date(Date.UTC(y!, (m! - 1), day!));
  dt.setUTCDate(dt.getUTCDate() + 1);
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(dt.getUTCDate()).padStart(2, "0");
  return `${yy}${mm}${dd}`;
}

function stampUTC(now: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return (
    `${now.getUTCFullYear()}${p(now.getUTCMonth() + 1)}${p(now.getUTCDate())}` +
    `T${p(now.getUTCHours())}${p(now.getUTCMinutes())}${p(now.getUTCSeconds())}Z`
  );
}

export function buildCalendar({
  name,
  entries,
  now,
}: {
  name: string;
  entries: CalEntry[];
  now?: Date;
}): string {
  const dtstamp = stampUTC(now ?? new Date());
  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Kreston Pedabo//Bridge//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeText(name)}`,
    "X-WR-TIMEZONE:Africa/Lagos",
    "REFRESH-INTERVAL;VALUE=DURATION:PT6H",
    "X-PUBLISHED-TTL:PT6H",
  ];

  for (const e of entries) {
    const end = e.endsOn ? addDay(e.endsOn) : addDay(e.startsOn);
    lines.push("BEGIN:VEVENT");
    lines.push(`UID:${escapeText(e.uid)}`);
    lines.push(`DTSTAMP:${dtstamp}`);
    lines.push(`SUMMARY:${escapeText(e.summary)}`);
    if (e.description) lines.push(`DESCRIPTION:${escapeText(e.description)}`);
    lines.push(`DTSTART;VALUE=DATE:${dateCompact(e.startsOn)}`);
    lines.push(`DTEND;VALUE=DATE:${end}`);
    if (e.kind) lines.push(`CATEGORIES:${escapeText(e.kind.toUpperCase())}`);
    if (e.kind === "deadline") {
      lines.push("BEGIN:VALARM");
      lines.push("ACTION:DISPLAY");
      lines.push("TRIGGER:-P1D");
      lines.push("DESCRIPTION:Reminder");
      lines.push("END:VALARM");
    }
    lines.push("END:VEVENT");
  }

  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}
