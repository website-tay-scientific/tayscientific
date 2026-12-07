import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { mailerFromEnv } from "@/lib/mailer";
import { company } from "@/lib/company";
import { SITE_URL } from "@/lib/seo";
import { DEVICE_NAMES, SOURCE_NAMES, pageName, slugsIn } from "@/lib/visitorLabels";
import { addDays, change, myDayStart, periodFor, todayMY } from "@/lib/visitorPeriods";

/**
 * MONTHLY "Website visitors" REPORT
 * When a month ends (from midnight on the 1st, Malaysia time) the website emails a summary of that month to
 * company.visitorReportEmails (or VISITOR_REPORT_TO in .env.local, comma separated). It is sent once per month.
 * After it is sent, a few totals are saved (for "compared with last month" next time) and ALL visitor records of that
 * month are deleted, so Supabase only keeps the current month (supabase-new-project-12-visitor-monthly.sql).
 * If the email fails, nothing is deleted and it tries again later. Test mode (EMAIL_TEST_TO) applies.
 */

type Stats = {
  views: number; visitors: number; series: { b: number; views: number; visitors: number }[];
  pages: { path: string; views: number }[]; sources: { source: string; n: number }[]; devices: { device: string; n: number }[];
};
/** Totals kept after a month's records are deleted. */
export type Summary = { visitors: number; views: number; counts: Record<string, number> };
type Actions = { counts: Record<string, number>; cart: { slug: string; n: number }[]; searches: { q: string; n: number }[]; cart_visitors: number; cart_then_sent: number };

export const reportRecipients = () =>
  (process.env.VISITOR_REPORT_TO ? process.env.VISITOR_REPORT_TO.split(",") : company.visitorReportEmails).map((s) => s.trim()).filter(Boolean);

/** First day of the month before today's (Malaysia time), e.g. "2026-11-01" on any day of December 2026. */
export const lastMonth = () => { const t = todayMY(); return addDays(`${t.slice(0, 8)}01`, -1).slice(0, 8) + "01"; };

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const num = (n: number) => n.toLocaleString("en-MY");

async function collect(db: SupabaseClient, month: string) {
  const p = periodFor("month", month);
  const prev = periodFor("month", addDays(p.from, -1));
  const rpc = async <T,>(fn: string, args: Record<string, unknown>) => {
    const { data, error } = await db.rpc(fn, args);
    if (error) throw new Error(`${fn}: ${error.message}`);
    return data as T;
  };
  const count = async (table: string, from: string, to: string) => {
    const { count: n, error } = await db.from(table).select("*", { count: "exact", head: true })
      .gte("created_at", myDayStart(from)).lt("created_at", myDayStart(addDays(to, 1)));
    return error ? null : n ?? 0;
  };
  const biz = (from: string, to: string) => Promise.all(
    [["Quotation requests", "quotations"], ["Enquiries", "enquiries"], ["Service requests", "service_requests"], ["Job applications", "job_applications"]]
      .map(async ([label, table]) => ({ label, n: await count(table, from, to) })),
  );
  // Last month's records are deleted after its report, so use the totals saved with that report when there are any
  const { data: saved } = await db.from("visitor_reports").select("summary").eq("month", prev.from).maybeSingle();
  const prevSummary = (saved as { summary: Summary | null } | null)?.summary ?? null;
  const [now, before, act, actBefore, bizNow, bizBefore] = await Promise.all([
    rpc<Stats>("visitor_stats", { p_from: p.from, p_to: p.to, p_group: "day" }),
    prevSummary ? Promise.resolve({ visitors: prevSummary.visitors, views: prevSummary.views } as Stats)
      : rpc<Stats>("visitor_stats", { p_from: prev.from, p_to: prev.to, p_group: "day" }),
    rpc<Actions>("visitor_actions", { p_from: p.from, p_to: p.to }),
    prevSummary ? Promise.resolve({ counts: prevSummary.counts ?? {} } as Actions) : rpc<Actions>("visitor_actions", { p_from: prev.from, p_to: prev.to }),
    biz(p.from, p.to), biz(prev.from, prev.to),
  ]);
  const productSlugs = [...slugsIn(now.pages.map((x) => x.path), "/products/"), ...act.cart.map((c) => c.slug)];
  const brandSlugs = slugsIn(now.pages.map((x) => x.path), "/brands/");
  const [prods, brands] = await Promise.all([
    productSlugs.length ? db.from("products").select("slug,name").in("slug", productSlugs) : Promise.resolve({ data: [] }),
    brandSlugs.length ? db.from("brands").select("slug,name").in("slug", brandSlugs) : Promise.resolve({ data: [] }),
  ]);
  return { p, prev, now, before, act, actBefore, bizNow, bizBefore,
    prods: (prods.data ?? []) as { slug: string; name: string }[], brands: (brands.data ?? []) as { slug: string; name: string }[] };
}

/** The report email for one month ("YYYY-MM-01"). */
export async function buildVisitorReport(db: SupabaseClient, month: string) {
  const r = await collect(db, month);
  const { p, prev, now, before, act, actBefore } = r;
  const soFar = p.isCurrent;
  const monthTitle = soFar ? `${p.title} (so far)` : p.title;
  const c = (a: Actions, k: string) => a.counts?.[k] ?? 0;
  const prodName = (slug: string) => r.prods.find((x) => x.slug === slug)?.name ?? slug;
  const rate = act.cart_visitors > 0 ? `${Math.round((act.cart_then_sent / act.cart_visitors) * 100)}%` : "–";
  const busiest = [...now.series].sort((a, b) => b.visitors - a.visitors)[0];
  const busiestDay = busiest && busiest.visitors > 0 ? `${new Date(addDays(p.from, busiest.b) + "T00:00:00Z").toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" })} (${num(busiest.visitors)} visitors)` : "";
  const avg = Math.round(now.visitors / Number((soFar ? todayMY() : p.to).slice(8)));  // days in the month (so far)

  type Tile = { label: string; value: string; nowN?: number; before?: number; note?: string };
  const tile = (label: string, n: number, before: number): Tile => ({ label, value: num(n), nowN: n, before });
  const prevShort = prev.title.split(" ")[0];
  const website: Tile[] = [tile("Visitors", now.visitors, before.visitors), tile("Page views", now.views, before.views)];
  const customers: Tile[] = r.bizNow.filter((b) => b.n !== null).map((b, i) => tile(b.label, b.n!, r.bizBefore[i]?.n ?? 0));
  const actions: Tile[] = [
    tile("Added to quote cart", c(act, "add_to_cart"), c(actBefore, "add_to_cart")),
    { label: "Sent quotation after adding", value: rate, note: act.cart_visitors > 0 ? `${num(act.cart_then_sent)} of ${num(act.cart_visitors)} visitors` : "Nobody added yet" },
    tile("WhatsApp clicks", c(act, "whatsapp"), c(actBefore, "whatsapp")),
    tile("Phone / email clicks", c(act, "phone") + c(act, "email"), c(actBefore, "phone") + c(actBefore, "email")),
  ];
  const top = (rows: { label: string; n: number }[]) => rows.slice(0, 5);
  const lists: { title: string; rows: { label: string; n: number }[] }[] = [
    { title: "Top pages", rows: top(now.pages.map((x) => ({ label: pageName(x.path, r.prods, r.brands), n: x.views }))) },
    { title: "Where visitors came from", rows: top(now.sources.map((x) => ({ label: SOURCE_NAMES[x.source] ?? x.source, n: x.n }))) },
    { title: "Most added to quote cart", rows: top(act.cart.map((x) => ({ label: prodName(x.slug), n: x.n }))) },
    { title: "Top searches", rows: top(act.searches.map((x) => ({ label: `“${x.q}”`, n: x.n }))) },
  ];
  const deviceTotal = now.devices.reduce((t, x) => t + x.n, 0) || 1;
  const devices = now.devices.map((x) => `${DEVICE_NAMES[x.device] ?? x.device} ${Math.round((x.n / deviceTotal) * 100)}%`).join(" · ");
  const topSource = now.sources[0] ? SOURCE_NAMES[now.sources[0].source] ?? now.sources[0].source : null;
  const link = `${SITE_URL}/admin/visitors`;

  const GREY = "#6B7280", INK = "#111827", FONT = "font-family:Arial,Helvetica,sans-serif";
  const changeText = (t: Tile) => {
    if (t.note) return `<span style="color:${GREY}">${esc(t.note)}</span>`;
    if (t.before === undefined || t.nowN === undefined) return "";
    const ch = change(t.nowN, t.before);
    const color = ch.tone === "up" ? "#15803D" : ch.tone === "down" ? "#B91C1C" : GREY;
    const txt = ch.tone === "same" ? "same as" : ch.text === "new" ? "up from" : `${ch.tone === "up" ? "▲" : "▼"} ${ch.text.replace(/^[+-]/, "")} vs`;
    return `<span style="color:${color}">${txt}</span> <span style="color:${GREY}">${esc(prevShort)} (${num(t.before)})</span>`;
  };
  const tiles = (list: Tile[], big = false) => {
    const rows: Tile[][] = [];
    for (let i = 0; i < list.length; i += 2) rows.push(list.slice(i, i + 2));
    return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rows.map((row) => `<tr>${row.map((t) => `
      <td width="50%" valign="top" style="padding:0 0 22px">
        <div style="font-size:13px;color:${GREY}">${esc(t.label)}</div>
        <div style="font-size:${big ? 36 : 24}px;font-weight:bold;color:${INK};line-height:1.2;margin-top:2px">${esc(t.value)}</div>
        <div style="font-size:12px;margin-top:2px">${changeText(t)}</div>
      </td>`).join("")}${row.length < 2 ? '<td width="50%"></td>' : ""}</tr>`).join("")}</table>`;
  };
  const heading = (t: string) => `<div style="font-size:11px;letter-spacing:1.5px;text-transform:uppercase;color:${GREY};font-weight:bold;margin:8px 0 14px">${esc(t)}</div>`;
  const divider = `<div style="border-top:1px solid #E5E7EB;margin:6px 0 24px"></div>`;
  const listHtml = (l: (typeof lists)[number]) => `
    <div style="font-size:14px;font-weight:bold;color:${INK};margin:0 0 6px">${esc(l.title)}</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:14px;margin-bottom:22px">
      ${l.rows.length ? l.rows.map((x, i) => `<tr>
        <td width="22" style="padding:5px 0;color:${GREY};vertical-align:top">${i + 1}.</td>
        <td style="padding:5px 8px 5px 0;color:${INK}">${esc(x.label)}</td>
        <td align="right" style="padding:5px 0;color:${INK};white-space:nowrap;font-weight:bold">${num(x.n)}</td></tr>`).join("")
        : `<tr><td style="padding:5px 0;color:${GREY}">Nothing this month.</td></tr>`}
    </table>`;
  const summary = [
    busiest && busiest.visitors > 0 ? `Busiest day was <b>${esc(busiestDay)}</b>.` : "",
    `On average <b>${num(avg)}</b> people visited each day.`,
    topSource ? `Most visitors came from <b>${esc(topSource)}</b>.` : "",
    devices ? `Devices: ${esc(devices)}.` : "",
  ].filter(Boolean).join("<br>");

  const html = `<!doctype html><html><body style="margin:0;padding:0;background:#F3F4F6">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F3F4F6"><tr><td align="center" style="padding:28px 12px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:#FFFFFF;border-radius:10px;${FONT};color:${INK}">
<tr><td style="padding:32px 32px 8px">
  <div style="font-size:12px;color:${GREY}">${esc(company.shortName)} · Monthly website report</div>
  <div style="font-size:28px;font-weight:bold;margin:4px 0 26px">${esc(monthTitle)}</div>
  ${tiles(website, true)}
  <div style="font-size:14px;line-height:1.7;color:#374151;background:#F9FAFB;border-radius:8px;padding:14px 16px;margin:0 0 28px">${summary}</div>
  ${customers.length ? heading("Received from customers") + tiles(customers) + divider : ""}
  ${heading("What visitors did")}${tiles(actions)}${divider}
  ${lists.map(listHtml).join("")}
  <div style="margin:8px 0 28px"><a href="${esc(link)}" style="display:inline-block;background:${INK};color:#FFFFFF;text-decoration:none;font-weight:bold;font-size:14px;padding:12px 20px;border-radius:8px">Open website visitors</a></div>
</td></tr>
<tr><td style="padding:16px 32px 26px;border-top:1px solid #E5E7EB;font-size:11px;line-height:1.6;color:#9CA3AF">
  Compared with ${esc(prev.title)}. Visitors = different people per day. Staff and search-engine robots are not counted, and no personal details are stored. Sent automatically at the end of each month; that month's visitor records are then deleted to save space.
</td></tr></table></td></tr></table></body></html>`;

  const line = (t: Tile) => `  ${t.label}: ${t.value}${t.note ? ` (${t.note})` : t.before !== undefined ? ` (${prevShort}: ${num(t.before)})` : ""}`;
  const text = [
    `${company.shortName} – Monthly website report – ${monthTitle}`, "",
    ...website.map(line), "", summary.replace(/<br>/g, "\n").replace(/<\/?b>/g, ""), "",
    ...(customers.length ? ["Received from customers:", ...customers.map(line), ""] : []),
    "What visitors did:", ...actions.map(line), "",
    ...lists.flatMap((l) => [l.title + ":", ...(l.rows.length ? l.rows.map((x, i) => `  ${i + 1}. ${x.label}: ${num(x.n)}`) : ["  Nothing this month."]), ""]),
    `Website visitors: ${link}`,
  ].join("\n");

  const summaryOut: Summary = { visitors: now.visitors, views: now.views, counts: act.counts ?? {} };
  return { subject: `Website visitors report – ${monthTitle}`, html, text, title: monthTitle, summary: summaryOut };
}

/** Email the report of one month to the report recipients. */
export async function sendVisitorReport(db: SupabaseClient, month: string) {
  const mail = mailerFromEnv();
  if (!mail) throw new Error("Email is not set up (SMTP settings)");
  const to = reportRecipients();
  if (!to.length) throw new Error("No report recipients");
  const r = await buildVisitorReport(db, month);
  await mail.mailer.sendMail({ from: mail.from, to, subject: r.subject, html: r.html, text: r.text });
  return { to, title: r.title, summary: r.summary };
}

/**
 * Send last month's report if it has not been sent yet, then delete last month's (and older) visitor records.
 * Safe to call often: each month is sent only once, even with several servers.
 */
export async function runMonthlyVisitorReport() {
  const db = createAdminClient();
  if (!db) return { ok: false, error: "SUPABASE_SERVICE_ROLE_KEY is not set" };
  const month = lastMonth();
  const { data: mine, error } = await db.rpc("claim_visitor_report", { p_month: month });
  if (error) return { ok: false, error: "Run supabase-new-project-12-visitor-monthly.sql: " + error.message };
  if (!mine) return { ok: true, month, sent: false, note: "Already sent" };
  try {
    const { to, summary } = await sendVisitorReport(db, month);
    const { error: finErr } = await db.rpc("finish_visitor_report", { p_month: month, p_sent: true, p_to: to.join(", "), p_summary: summary });
    if (finErr) throw new Error(finErr.message);
  } catch (e) {
    await db.rpc("finish_visitor_report", { p_month: month, p_sent: false, p_to: "", p_summary: null });
    return { ok: false, month, error: e instanceof Error ? e.message : String(e) };
  }
  const { data: deleted, error: delErr } = await db.rpc("clear_visitor_month", { p_month: month });
  if (delErr) console.error("Visitor records not deleted:", delErr.message);
  return { ok: true, month, sent: true, deleted: deleted ?? null };
}

// Checked by the visitor counter at most once every 30 minutes per server, and not again once this month's report is done.
let nextCheck = 0;
let doneFor = "";
export function maybeRunMonthlyVisitorReport() {
  const month = lastMonth();
  if (doneFor === month || Date.now() < nextCheck) return;
  nextCheck = Date.now() + 30 * 60_000;
  runMonthlyVisitorReport()
    .then((r) => {
      if (r.ok) doneFor = month;
      if (r.ok && r.sent) console.log(`Visitor report for ${month} emailed.`);
      if (!r.ok) console.error("Visitor report:", r.error);
    })
    .catch((e) => console.error("Visitor report:", e));
}
