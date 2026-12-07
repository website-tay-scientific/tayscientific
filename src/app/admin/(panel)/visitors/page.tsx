import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { getAdminAccess } from "@/lib/adminAccess";
import PeriodPicker from "./PeriodPicker";
import EmailReportButton from "./EmailReportButton";
import { reportRecipients } from "@/lib/visitorReport";
import { DEVICE_NAMES, SOURCE_NAMES, pageName, slugsIn } from "@/lib/visitorLabels";
import {
  PERIODS, addDays, change, comparisonRange, keptFrom, myDayStart, nextAnchor, periodFor, previousAnchor, readPeriod, todayMY, type Period,
} from "@/lib/visitorPeriods";

export const dynamic = "force-dynamic";
export const metadata = { title: "Website visitors" };

type Stats = {
  views: number; visitors: number;
  series: { b: number; views: number; visitors: number }[];
  pages: { path: string; views: number }[];
  sources: { source: string; n: number }[];
  devices: { device: string; n: number }[];
};
type Supa = NonNullable<Awaited<ReturnType<typeof createClient>>>;

type Actions = {
  counts: Record<string, number>;
  cart: { slug: string; n: number }[];
  searches: { q: string; n: number }[];
  cart_visitors: number; cart_then_sent: number;
};

async function actions(supabase: Supa, from: string, to: string) {
  const { data, error } = await supabase.rpc("visitor_actions", { p_from: from, p_to: to });
  return error ? null : (data as Actions);
}

async function stats(supabase: Supa, from: string, to: string, group: string) {
  const { data, error } = await supabase.rpc("visitor_stats", { p_from: from, p_to: to, p_group: group });
  return { data: data as Stats | null, error };
}

/** Business numbers for the same period (only the areas this admin can open). */
async function businessCounts(supabase: Supa, from: string, to: string) {
  const access = await getAdminAccess();
  const range = (q: any) => q.gte("created_at", myDayStart(from)).lt("created_at", myDayStart(addDays(to, 1))); // eslint-disable-line @typescript-eslint/no-explicit-any
  const count = async (table: string) => {
    const { count: n, error } = await range(supabase.from(table).select("*", { count: "exact", head: true }));
    return error ? null : n ?? 0;
  };
  const items: { label: string; table: string }[] = [
    ...(access?.sales ? [{ label: "Quotation requests", table: "quotations" }, { label: "Enquiries", table: "enquiries" }] : []),
    ...(access?.services ? [{ label: "Service requests", table: "service_requests" }] : []),
    ...(access?.finance ? [{ label: "Job applications", table: "job_applications" }] : []),
  ];
  return Promise.all(items.map(async (i) => ({ label: i.label, n: await count(i.table) })));
}

function Change({ now, before }: { now: number; before: number }) {
  const c = change(now, before);
  const cls = c.tone === "up" ? "bg-green-100 text-green-800" : c.tone === "down" ? "bg-red-100 text-red-800" : "bg-mist text-slate";
  return <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${cls}`}>{c.tone === "up" ? "▲ " : c.tone === "down" ? "▼ " : ""}{c.text}</span>;
}

function Metric({ label, now, before, vs }: { label: string; now: number | null; before: number | null; vs: string }) {
  return (
    <div className="rounded-xl border border-line bg-white p-4 sm:p-5">
      <p className="text-sm text-slate">{label}</p>
      <p className="mt-1 text-2xl font-bold sm:text-3xl">{now === null ? "–" : now.toLocaleString("en-MY")}</p>
      {now !== null && before !== null && (
        <p className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate"><Change now={now} before={before} /> vs {vs} ({before.toLocaleString("en-MY")})</p>
      )}
    </div>
  );
}

/** Bar chart: this period (blue) next to the period before (grey). */
function Chart({ p, now, before, nowName, beforeName }: { p: Period; now: Stats; before: Stats | null; nowName: string; beforeName: string }) {
  const val = (st: Stats | null, b: number) => st?.series.find((x) => x.b === b)?.visitors ?? 0;
  const max = Math.max(1, ...p.bars.map((x) => Math.max(val(now, x.b), val(before, x.b))));
  const W = 900, H = 230, top = 22, bottom = 28, n = p.bars.length, slot = W / n;
  const bw = Math.max(2, Math.min(18, slot * 0.36));
  const every = n > 24 ? 5 : n > 12 ? 3 : 1;
  const y = (v: number) => top + (H - top - bottom) * (1 - v / max);
  return (
    <div className="rounded-xl border border-line bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-semibold">Visitors {p.group === "hour" ? "per hour" : p.group === "day" ? "per day" : "per month"}</p>
        <p className="flex items-center gap-4 text-xs text-slate">
          <span className="flex items-center gap-1.5"><span className="inline-block h-3 w-3 rounded-sm bg-brand" />{nowName}</span>
          <span className="flex items-center gap-1.5"><span className="inline-block h-3 w-3 rounded-sm bg-slate/30" />{beforeName}</span>
        </p>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="mt-3 h-auto w-full" role="img" aria-label={`Visitors ${nowName} compared with ${beforeName}`}>
        {[0.25, 0.5, 0.75, 1].map((f) => (
          <g key={f}>
            <line x1={0} x2={W} y1={y(max * f)} y2={y(max * f)} stroke="currentColor" className="text-line" strokeWidth={1} />
            <text x={2} y={y(max * f) - 3} fontSize={11} className="fill-slate">{Math.round(max * f)}</text>
          </g>
        ))}
        {p.bars.map((x, i) => {
          const cx = slot * i + slot / 2, a = val(before, x.b), c = val(now, x.b);
          return (
            <g key={x.b}>
              <rect x={cx - bw - 1} y={y(a)} width={bw} height={H - bottom - y(a)} rx={2} className="fill-slate/30"><title>{`${beforeName}, ${x.label}: ${a} visitors`}</title></rect>
              <rect x={cx + 1} y={y(c)} width={bw} height={H - bottom - y(c)} rx={2} className="fill-brand"><title>{`${nowName}, ${x.label}: ${c} visitors`}</title></rect>
              {i % every === 0 && <text x={cx} y={H - 8} fontSize={12} textAnchor="middle" className="fill-slate">{x.label}</text>}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function Bars({ title, rows, empty }: { title: string; rows: { label: string; n: number; href?: string }[]; empty: string }) {
  const total = rows.reduce((t, r) => t + r.n, 0);
  const max = Math.max(1, ...rows.map((r) => r.n));
  return (
    <div className="rounded-xl border border-line bg-white p-5">
      <p className="font-semibold">{title}</p>
      {rows.length === 0 ? <p className="mt-3 text-sm text-slate">{empty}</p> : (
        <ul className="mt-3 space-y-2.5">
          {rows.map((r) => (
            <li key={r.label} className="text-sm">
              <div className="flex justify-between gap-3">
                {r.href ? <a href={r.href} target="_blank" rel="noopener" className="truncate hover:text-brand hover:underline">{r.label}</a> : <span className="truncate">{r.label}</span>}
                <span className="shrink-0 font-semibold">{r.n.toLocaleString("en-MY")} <span className="font-normal text-slate">· {Math.round((r.n / Math.max(1, total)) * 100)}%</span></span>
              </div>
              <div className="mt-1 h-1.5 rounded-full bg-mist"><div className="h-1.5 rounded-full bg-brand" style={{ width: `${(r.n / max) * 100}%` }} /></div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default async function VisitorsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const supabase = (await createClient())!;
  const { kind, anchor } = readPeriod(await searchParams);
  const p = periodFor(kind, anchor);
  const prev = periodFor(kind, previousAnchor(p));
  const cmp = comparisonRange(p);
  const sameAsPrev = cmp.from === prev.from && cmp.to === prev.to;

  const [cur, prevFull, cmpStats, bizNow, bizBefore, actNow, actBefore] = await Promise.all([
    stats(supabase, p.from, p.to, p.group),
    stats(supabase, prev.from, prev.to, p.group),
    sameAsPrev ? Promise.resolve(null) : stats(supabase, cmp.from, cmp.to, p.group),
    businessCounts(supabase, p.from, p.to),
    businessCounts(supabase, cmp.from, cmp.to),
    actions(supabase, p.from, p.to),
    actions(supabase, cmp.from, cmp.to),
  ]);
  // Only this month's records are kept: no comparison when the period before reaches into last month (it was deleted)
  const kept = keptFrom();
  const canCompare = cmp.from >= kept;
  const before = !canCompare ? null : sameAsPrev ? prevFull.data : cmpStats?.data ?? null;
  const actBeforeShown = canCompare ? actBefore : null;
  const prevChart = prev.from >= kept ? prevFull.data : null;

  const link = (k: string, d: string) => `/admin/visitors?p=${k}&d=${d}`;
  const nxt = nextAnchor(p);

  if (cur.error || !cur.data) {
    return (
      <>
        <h1 className="text-4xl font-bold">Website visitors</h1>
        <p className="mt-4 rounded-xl border border-line bg-white p-6 text-slate">
          Visitor statistics are not set up yet. Run <strong>supabase-new-project-9-visitor-stats.sql</strong> in Supabase → SQL Editor, then refresh this page.
        </p>
      </>
    );
  }
  const s = cur.data;

  // Product and brand names for the lists
  const productSlugs = [...slugsIn(s.pages.map((x) => x.path), "/products/"), ...(actNow?.cart ?? []).map((c) => c.slug)];
  const brandSlugs = slugsIn(s.pages.map((x) => x.path), "/brands/");
  const [prods, brands] = await Promise.all([
    productSlugs.length ? supabase.from("products").select("slug,name").in("slug", productSlugs) : Promise.resolve({ data: [] }),
    brandSlugs.length ? supabase.from("brands").select("slug,name").in("slug", brandSlugs) : Promise.resolve({ data: [] }),
  ]);
  const prodList = (prods.data ?? []) as { slug: string; name: string }[];
  const nameOf = (path: string) => pageName(path, prodList, (brands.data ?? []) as { slug: string; name: string }[]);
  const productName = (slug: string) => prodList.find((x) => x.slug === slug)?.name ?? slug;
  const c = (k: string, a: Actions | null) => a?.counts?.[k] ?? 0;
  const rate = actNow && actNow.cart_visitors > 0 ? Math.round((actNow.cart_then_sent / actNow.cart_visitors) * 100) : null;

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <h1 className="text-4xl font-bold">Website visitors</h1>
          <p className="mt-1 text-slate">How many people visit the website, which pages they open and where they come from.</p>
          <p className="mt-1 text-sm text-slate">
            Only this month is kept. When the month ends, its report is emailed to {reportRecipients().join(", ")} and the month&apos;s visitor records are deleted to save space.
          </p>
        </div>
        <EmailReportButton to={reportRecipients()} />
      </div>

      {/* Day / Week / Month / Year, and previous / next */}
      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        <nav aria-label="Period" className="inline-flex rounded-lg border border-line bg-white p-1">
          {PERIODS.map((x) => (
            <Link key={x.kind} href={link(x.kind, anchor)} aria-current={x.kind === kind ? "page" : undefined}
              className={`rounded-md px-4 py-1.5 text-sm font-semibold ${x.kind === kind ? "bg-ink text-white" : "text-slate hover:bg-mist hover:text-ink"}`}>
              {x.label}
            </Link>
          ))}
        </nav>
        <div className="flex flex-wrap items-center gap-2">
          {prev.to >= kept ? <Link href={link(kind, previousAnchor(p))} className="btn-line px-3" aria-label="Previous period">‹</Link>
            : <span className="btn-line cursor-not-allowed px-3 opacity-40" aria-hidden="true">‹</span>}
          <PeriodPicker kind={kind} anchor={anchor} today={todayMY()} min={kept}
            note={[p.isCurrent ? { day: "Today", week: "This week", month: "This month", year: "This year" }[kind] : "", kind === "week" ? p.title : ""].filter(Boolean).join(" · ")} />
          {nxt ? <Link href={link(kind, nxt)} className="btn-line px-3" aria-label="Next period">›</Link>
            : <span className="btn-line cursor-not-allowed px-3 opacity-40" aria-hidden="true">›</span>}
          {!p.isCurrent && <Link href={link(kind, todayMY())} className="ml-1 text-sm font-semibold text-brand hover:underline">Today</Link>}
        </div>
      </div>

      <h2 className="mt-8 text-lg font-bold">Website</h2>
      <div className="mt-2 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <Metric label="Visitors" now={s.visitors} before={before?.visitors ?? null} vs={cmp.label} />
        <Metric label="Page views" now={s.views} before={before?.views ?? null} vs={cmp.label} />
      </div>

      <h2 className="mt-6 text-lg font-bold">What visitors did</h2>
      {actNow ? (
        <div className="mt-2 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          <Metric label="Added to quote cart" now={c("add_to_cart", actNow)} before={actBeforeShown ? c("add_to_cart", actBeforeShown) : null} vs={cmp.label} />
          <div className="rounded-xl border border-line bg-white p-4 sm:p-5">
            <p className="text-sm text-slate">Quote cart → sent quotation</p>
            <p className="mt-1 text-2xl font-bold sm:text-3xl">{rate === null ? "–" : `${rate}%`}</p>
            <p className="mt-2 text-xs text-slate">
              {actNow.cart_visitors === 0 ? "Nobody added to the quote cart yet." : `${actNow.cart_then_sent} of ${actNow.cart_visitors} visitors who added products sent the quotation request.`}
            </p>
          </div>
          <Metric label="Clicked WhatsApp" now={c("whatsapp", actNow)} before={actBeforeShown ? c("whatsapp", actBeforeShown) : null} vs={cmp.label} />
          <Metric label="Clicked phone or email" now={c("phone", actNow) + c("email", actNow)} before={actBeforeShown ? c("phone", actBefore) + c("email", actBefore) : null} vs={cmp.label} />
        </div>
      ) : (
        <p className="mt-2 rounded-xl border border-line bg-white p-5 text-sm text-slate">
          To see what visitors do (quote cart, WhatsApp clicks, searches and journeys), run <strong>supabase-new-project-10-visitor-actions.sql</strong> in Supabase → SQL Editor.
        </p>
      )}

      {bizNow.length > 0 && (
        <>
          <h2 className="mt-6 text-lg font-bold">Received from customers</h2>
          <div className="mt-2 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
            {bizNow.map((b, i) => (
              <Metric key={b.label} label={b.label} now={b.n} before={bizBefore[i]?.n ?? null} vs={cmp.label} />
            ))}
          </div>
        </>
      )}

      <div className="mt-6">
        <Chart p={p} now={s} before={prevChart} nowName={p.isCurrent ? { day: "Today", week: "This week", month: "This month", year: "This year" }[kind] : p.title} beforeName={p.isCurrent ? { day: "Yesterday", week: "Last week", month: "Last month", year: "Last year" }[kind] : prev.title} />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Bars title="Most viewed pages" empty="No visits in this period."
          rows={s.pages.map((x) => ({ label: nameOf(x.path), n: x.views, href: x.path === "/service-report" ? undefined : x.path }))} />
        <Bars title="Came from" empty="No visits in this period."
          rows={s.sources.map((x) => ({ label: SOURCE_NAMES[x.source] ?? x.source, n: x.n }))} />
        <Bars title="Phone or computer" empty="No visits in this period."
          rows={s.devices.map((x) => ({ label: DEVICE_NAMES[x.device] ?? x.device, n: x.n }))} />
      </div>

      {actNow && (
        <div className="mt-4 grid gap-4 lg:grid-cols-3">
          <Bars title="Most added to quote cart" empty="Nothing added to the quote cart in this period."
            rows={actNow.cart.map((x) => ({ label: productName(x.slug), n: x.n, href: `/products/${x.slug}` }))} />
          <Bars title="What people searched for" empty="No product searches in this period."
            rows={actNow.searches.map((x) => ({ label: `“${x.q}”`, n: x.n }))} />
          <Link href={`/admin/visitors/journeys?from=${p.from}&to=${p.to > todayMY() ? todayMY() : p.to}`}
            className="group flex flex-col justify-between rounded-xl border border-line bg-white p-5 transition hover:border-brand hover:shadow-md">
            <div>
              <p className="font-semibold group-hover:text-brand">Visitor journeys</p>
              <p className="mt-2 text-sm text-slate">
                Step by step, what each (anonymous) visitor did: where they came from, the pages they opened, what they added to the quote cart and whether they sent it.
              </p>
            </div>
            <span className="mt-4 text-sm font-semibold text-brand">See journeys for this period →</span>
          </Link>
        </div>
      )}

      <p className="mt-6 text-xs text-slate">
        Visitors = different people per day (someone who visits on 3 days counts 3 times). Page views = every page opened.
        Staff signed in to the admin and search-engine robots are not counted. No cookies or personal details are stored.
        {p.isCurrent && kind !== "day" && canCompare && " While a period is still running, it is compared with the same days of the period before."}
        {!canCompare && " No comparison is shown when the period before is in last month (last month's records were emailed and deleted)."}
      </p>
    </>
  );
}
