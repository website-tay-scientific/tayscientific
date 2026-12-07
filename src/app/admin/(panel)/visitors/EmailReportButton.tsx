"use client";
import { useState } from "react";

/** Emails this month's report so far (the same email that is sent automatically when the month ends). Nothing is deleted. */
export default function EmailReportButton({ to }: { to: string[] }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  async function send() {
    if (!confirm(`Email this month's report (so far) to ${to.join(", ")}?\n\nNothing is deleted. The full month's report is sent automatically when the month ends.`)) return;
    setBusy(true); setMsg("");
    try {
      const res = await fetch("/api/visitor-report", { method: "POST" });
      const r = await res.json();
      setMsg(!r.ok ? `Could not send: ${r.error}` : r.testInbox ? `TEST MODE: sent to ${r.testInbox} only (not to ${r.to.join(", ")}).` : `Report sent to ${r.to.join(", ")}.`);
    } catch { setMsg("Could not send the report. Please try again."); }
    setBusy(false);
  }
  return (
    <div className="flex flex-col items-end gap-1">
      <button type="button" onClick={send} disabled={busy} className="btn-line">{busy ? "Sending..." : "Email this month's report"}</button>
      {msg && <p role="status" className="max-w-sm text-right text-sm text-slate">{msg}</p>}
    </div>
  );
}
