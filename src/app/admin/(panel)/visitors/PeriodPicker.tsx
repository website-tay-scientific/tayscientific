"use client";
import { useState } from "react";
import type { PeriodKind } from "@/lib/visitorPeriods";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const FIRST_YEAR = 2024;
const pad = (n: number) => String(n).padStart(2, "0");

/** Choose the day / week / month / year to show: a calendar for day and week, drop-downs for month and year. */
export default function PeriodPicker({ kind, anchor, today, note, min }: { kind: PeriodKind; anchor: string; today: string; note?: string; min?: string }) {
  const [pending, setPending] = useState(false);
  // A normal page load (simple and reliable); the page shows the new period straight away
  const go = (d: string) => { setPending(true); window.location.assign(`/admin/visitors?p=${kind}&d=${d}`); };

  const [y, m] = anchor.split("-").map(Number);
  const [ty, tm] = today.split("-").map(Number);
  const years = Array.from({ length: ty - Math.min(FIRST_YEAR, y) + 1 }, (_, i) => ty - i); // newest first

  const yearSelect = (onPick: (year: number) => void) => (
    <select aria-label="Year" value={y} onChange={(e) => onPick(Number(e.target.value))} className="field w-auto py-1.5 pr-8 font-semibold">
      {years.map((yr) => <option key={yr} value={yr}>{yr}</option>)}
    </select>
  );

  return (
    <div className={`flex flex-wrap items-center justify-center gap-2 ${pending ? "opacity-60" : ""}`} aria-busy={pending}>
      {(kind === "day" || kind === "week") && (
        <>
          <input type="date" aria-label={kind === "day" ? "Choose a day" : "Choose any day in the week"} value={anchor}
            min={min ?? `${FIRST_YEAR}-01-01`} max={today}
            onChange={(e) => { const v = e.target.value; if (v) go(v > today ? today : min && v < min ? min : v); }}
            className="field w-auto py-1.5 font-semibold" />
        </>
      )}

      {kind === "month" && (
        <>
          <select aria-label="Month" value={m} className="field w-auto py-1.5 pr-8 font-semibold"
            onChange={(e) => go(`${y}-${pad(Number(e.target.value))}-01`)}>
            {MONTHS.map((name, i) => (
              <option key={name} value={i + 1} disabled={y === ty && i + 1 > tm}>{name}</option>
            ))}
          </select>
          {yearSelect((yr) => go(`${yr}-${pad(yr === ty && m > tm ? tm : m)}-01`))}
        </>
      )}

      {kind === "year" && yearSelect((yr) => go(`${yr}-01-01`))}
      {note && <span className="text-sm text-slate">{note}</span>}
    </div>
  );
}
