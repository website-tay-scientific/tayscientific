/** Day / week / month / year periods for the admin "Website visitors" page (Malaysia dates, weeks start Monday). */
export type PeriodKind = "day" | "week" | "month" | "year";
/** Tabs on the Website visitors page. Only the current month is kept in the database, so only Day and Week. */
export const PERIODS: { kind: PeriodKind; label: string }[] = [{ kind: "day", label: "Day" }, { kind: "week", label: "Week" }];

export type Period = {
  kind: PeriodKind;
  from: string; to: string;               // YYYY-MM-DD, inclusive
  group: "hour" | "day" | "month";        // chart bars
  bars: { b: number; label: string }[];   // every bar, in order
  title: string;                          // "Tuesday, 1 December 2026"
  prevName: string;                       // "yesterday", "last week"...
  isCurrent: boolean;                     // includes today
};

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** Today's date in Malaysia, YYYY-MM-DD. */
export const todayMY = () => new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);

// Date helpers on plain YYYY-MM-DD strings (UTC maths, so no time-zone surprises)
const d = (s: string) => new Date(s + "T00:00:00Z");
const s = (x: Date) => x.toISOString().slice(0, 10);
/** First day of the current month: visitor records before this are emailed as a report and deleted. */
export const keptFrom = () => todayMY().slice(0, 8) + "01";
export const addDays = (str: string, n: number) => { const x = d(str); x.setUTCDate(x.getUTCDate() + n); return s(x); };
const daysBetween = (a: string, b: string) => Math.round((d(b).getTime() - d(a).getTime()) / 86_400_000);
const fmt = (str: string, withYear = true) => { const x = d(str); return `${x.getUTCDate()} ${MONTHS[x.getUTCMonth()].slice(0, 3)}${withYear ? " " + x.getUTCFullYear() : ""}`; };

export function readPeriod(sp: Record<string, string | string[] | undefined>): { kind: PeriodKind; anchor: string } {
  const p = typeof sp.p === "string" ? sp.p : "";
  const kind: PeriodKind = p === "day" ? "day" : "week";
  const a = typeof sp.d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(sp.d) && !isNaN(d(sp.d).getTime()) ? sp.d : todayMY();
  return { kind, anchor: a > todayMY() ? todayMY() : a < keptFrom() ? keptFrom() : a };
}

export function periodFor(kind: PeriodKind, anchor: string): Period {
  const today = todayMY();
  const x = d(anchor);
  let from: string, to: string, group: Period["group"], bars: Period["bars"], title: string, prevName: string;
  if (kind === "day") {
    from = to = anchor; group = "hour";
    bars = Array.from({ length: 24 }, (_, h) => ({ b: h, label: h === 0 ? "12am" : h < 12 ? `${h}am` : h === 12 ? "12pm" : `${h - 12}pm` }));
    title = `${DAYS[x.getUTCDay()]}, ${fmt(anchor)}`; prevName = "the day before";
  } else if (kind === "week") {
    from = addDays(anchor, -((x.getUTCDay() + 6) % 7)); to = addDays(from, 6); group = "day";
    bars = Array.from({ length: 7 }, (_, i) => ({ b: i, label: DAYS[(i + 1) % 7].slice(0, 3) }));
    title = `${fmt(from, false)} – ${fmt(to)}`; prevName = "the week before";
  } else if (kind === "month") {
    from = s(new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth(), 1)));
    to = s(new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth() + 1, 0)));
    group = "day";
    bars = Array.from({ length: daysBetween(from, to) + 1 }, (_, i) => ({ b: i, label: String(i + 1) }));
    title = `${MONTHS[x.getUTCMonth()]} ${x.getUTCFullYear()}`; prevName = "the month before";
  } else {
    from = `${x.getUTCFullYear()}-01-01`; to = `${x.getUTCFullYear()}-12-31`; group = "month";
    bars = MONTHS.map((m, i) => ({ b: i + 1, label: m.slice(0, 3) }));
    title = String(x.getUTCFullYear()); prevName = "the year before";
  }
  const isCurrent = from <= today && today <= to;
  if (isCurrent) prevName = { day: "yesterday", week: "last week", month: "last month", year: "last year" }[kind];
  return { kind, from, to, group, bars, title, prevName, isCurrent };
}

/** The period just before (any date inside it works as anchor). */
export const previousAnchor = (p: Period) => addDays(p.from, -1);
/** The period just after, or null if it is in the future. */
export function nextAnchor(p: Period): string | null {
  const n = addDays(p.to, 1);
  return n > todayMY() ? null : n;
}

/**
 * Fair comparison while a period is still running: "1–8 Dec" is compared with "1–8 Nov", not the whole of November.
 * Returns the date range to compare with, and how to describe it.
 */
export function comparisonRange(p: Period): { from: string; to: string; label: string } {
  const prev = periodFor(p.kind, previousAnchor(p));
  if (!p.isCurrent) return { from: prev.from, to: prev.to, label: prev.title };
  if (p.kind === "day") return { from: prev.from, to: prev.to, label: "yesterday (whole day)" };
  const soFar = daysBetween(p.from, todayMY());
  let to = addDays(prev.from, soFar);
  if (to > prev.to) to = prev.to;
  const label = p.kind === "week" ? "same days last week" : p.kind === "month" ? `${fmt(prev.from, false)} – ${fmt(to, false)} last month` : `1 Jan – ${fmt(to, false)} last year`;
  return { from: prev.from, to, label };
}

/** "+12%", "-5%", "new" or "no change". */
export function change(now: number, before: number): { text: string; tone: "up" | "down" | "same" } {
  if (before === 0) return now === 0 ? { text: "no change", tone: "same" } : { text: "new", tone: "up" };
  const pct = Math.round(((now - before) / before) * 100);
  if (pct === 0) return { text: "no change", tone: "same" };
  return { text: `${pct > 0 ? "+" : ""}${pct}%`, tone: pct > 0 ? "up" : "down" };
}

/** Malaysia day range as UTC timestamps, for created_at filters. */
export const myDayStart = (str: string) => new Date(d(str).getTime() - 8 * 3600_000).toISOString();
