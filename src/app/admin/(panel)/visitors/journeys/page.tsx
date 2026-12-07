import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { addDays, keptFrom, todayMY } from "@/lib/visitorPeriods";
import { ACTION_NAMES, DEVICE_NAMES, SOURCE_NAMES, pageName, slugsIn } from "@/lib/visitorLabels";

export const dynamic = "force-dynamic";
export const metadata = { title: "Visitor journeys" };

const PER_PAGE = 20;
type Step = { t: string; type: string; path?: string; label?: string | null };
type Journey = { code: string; day: string; started: string; pages: number; minutes: number; source: string | null; device: string; sent: boolean; steps: Step[] | null };

const FILTERS = [
  { key: "all", label: "All visitors" },
  { key: "sent", label: "Sent a form" },
  { key: "cart_not_sent", label: "Added to cart but did not send" },
] as const;

const isDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
const time = (iso: string) => new Date(iso).toLocaleTimeString("en-MY", { timeZone: "Asia/Kuala_Lumpur", hour: "numeric", minute: "2-digit" });
const dayName = (iso: string) => new Date(iso).toLocaleDateString("en-MY", { timeZone: "Asia/Kuala_Lumpur", weekday: "short", day: "numeric", month: "short" });

/** Colour and icon for each kind of step. */
function stepStyle(type: string) {
  if (type === "page") return { dot: "bg-slate/40", text: "" };
  if (type.endsWith("_sent")) return { dot: "bg-green-600", text: "font-semibold text-green-800" };
  if (type === "add_to_cart") return { dot: "bg-accent", text: "font-semibold" };
  return { dot: "bg-brand", text: "font-semibold" };
}

export default async function JourneysPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const today = todayMY();
  const oldest = keptFrom();   // only this month is kept
  let to = isDate(sp.to) && sp.to <= today ? sp.to : today;
  let from = isDate(sp.from) ? sp.from : addDays(to, -6);
  if (from < oldest) from = oldest;
  if (to < from) to = from;
  const filter = FILTERS.find((f) => f.key === sp.filter)?.key ?? "all";
  const page = Math.max(1, Number(sp.page) || 1);

  const supabase = (await createClient())!;
  const { data, error } = await supabase.rpc("visitor_journeys", {
    p_from: from, p_to: to, p_filter: filter, p_limit: PER_PAGE, p_offset: (page - 1) * PER_PAGE,
  });
  const result = (data ?? { total: 0, items: [] }) as { total: number; items: Journey[] };

  // Names for products / brands mentioned in the steps
  const paths = result.items.flatMap((j) => (j.steps ?? []).map((s) => s.path ?? ""));
  const cartSlugs = result.items.flatMap((j) => (j.steps ?? []).filter((s) => s.type === "add_to_cart" && s.label).map((s) => s.label as string));
  const productSlugs = [...new Set([...slugsIn(paths, "/products/"), ...cartSlugs])];
  const brandSlugs = slugsIn(paths, "/brands/");
  const [prods, brands] = await Promise.all([
    productSlugs.length ? supabase.from("products").select("slug,name").in("slug", productSlugs) : Promise.resolve({ data: [] }),
    brandSlugs.length ? supabase.from("brands").select("slug,name").in("slug", brandSlugs) : Promise.resolve({ data: [] }),
  ]);
  const prodList = (prods.data ?? []) as { slug: string; name: string }[];
  const brandList = (brands.data ?? []) as { slug: string; name: string }[];
  const describe = (s: Step) => {
    if (s.type === "page") return `Opened ${pageName(s.path ?? "", prodList, brandList)}`;
    if (s.type === "add_to_cart") return `${ACTION_NAMES.add_to_cart}: ${prodList.find((p) => p.slug === s.label)?.name ?? s.label}`;
    if (s.type === "search") return `Searched for “${s.label}”`;
    return ACTION_NAMES[s.type] ?? s.type;
  };

  const link = (o: Partial<{ from: string; to: string; filter: string; page: number }>) => {
    const q = new URLSearchParams({ from, to, filter, page: "1", ...Object.fromEntries(Object.entries(o).map(([k, v]) => [k, String(v)])) });
    return `/admin/visitors/journeys?${q}`;
  };
  const ranges = [
    { label: "Today", from: today, to: today },
    { label: "Last 7 days", from: addDays(today, -6) < oldest ? oldest : addDays(today, -6), to: today },
    { label: "This month", from: oldest, to: today },
  ];
  const pages = Math.max(1, Math.ceil(result.total / PER_PAGE));

  return (
    <>
      <Link href="/admin/visitors" className="text-sm font-semibold text-brand hover:underline">← Website visitors</Link>
      <h1 className="mt-2 text-4xl font-bold">Visitor journeys</h1>
      <p className="mt-1 text-slate">
        What each visitor did, step by step. Visitors are anonymous: the code (e.g. #4F2A1) is only for this list and changes every day.
      </p>

      <div className="mt-6 flex flex-wrap items-center gap-3">
        <nav aria-label="Dates" className="inline-flex flex-wrap rounded-lg border border-line bg-white p-1">
          {ranges.map((r) => {
            const on = r.from === from && r.to === to;
            return (
              <Link key={r.label} href={link({ from: r.from, to: r.to })} aria-current={on ? "page" : undefined}
                className={`rounded-md px-3 py-1.5 text-sm font-semibold ${on ? "bg-ink text-white" : "text-slate hover:bg-mist hover:text-ink"}`}>{r.label}</Link>
            );
          })}
        </nav>
        <form action="/admin/visitors/journeys" className="flex flex-wrap items-center gap-2 text-sm">
          <input type="hidden" name="filter" value={filter} />
          <label className="sr-only" htmlFor="jf">From</label>
          <input id="jf" type="date" name="from" defaultValue={from} min={oldest} max={today} className="field w-auto py-1.5" />
          <span className="text-slate">to</span>
          <label className="sr-only" htmlFor="jt">To</label>
          <input id="jt" type="date" name="to" defaultValue={to} min={oldest} max={today} className="field w-auto py-1.5" />
          <button type="submit" className="btn-line py-1.5">Show</button>
        </form>
      </div>

      <nav aria-label="Filter" className="mt-3 flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <Link key={f.key} href={link({ filter: f.key })} aria-current={f.key === filter ? "page" : undefined}
            className={`rounded-full border px-3 py-1 text-sm font-semibold ${f.key === filter ? "border-ink bg-ink text-white" : "border-line bg-white text-slate hover:border-ink hover:text-ink"}`}>
            {f.label}
          </Link>
        ))}
      </nav>

      {error ? (
        <p className="mt-6 rounded-xl border border-line bg-white p-6 text-slate">
          Journeys are not set up yet. Run <strong>supabase-new-project-10-visitor-actions.sql</strong> in Supabase → SQL Editor, then refresh this page.
        </p>
      ) : (
        <>
          <p className="mt-6 text-sm text-slate">{result.total.toLocaleString("en-MY")} {result.total === 1 ? "visitor" : "visitors"} · newest first</p>
          {result.items.length === 0 && <p className="mt-3 rounded-xl border border-line bg-white p-6 text-slate">No visitors match these choices.</p>}
          <ul className="mt-3 space-y-3">
            {result.items.map((j) => (
              <li key={j.code + j.started} className="rounded-xl border border-line bg-white p-5">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                  <span className="font-bold">#{j.code}</span>
                  <span className="text-slate">{dayName(j.started)}, {time(j.started)}</span>
                  <span className="rounded-full bg-mist px-2 py-0.5 text-xs font-semibold text-slate">{DEVICE_NAMES[j.device] ?? j.device}</span>
                  <span className="rounded-full bg-mist px-2 py-0.5 text-xs font-semibold text-slate">From: {SOURCE_NAMES[j.source ?? ""] ?? j.source ?? "unknown"}</span>
                  <span className="text-slate">{j.pages} {j.pages === 1 ? "page" : "pages"} · {Math.max(1, j.minutes)} min</span>
                  {j.sent
                    ? <span className="ml-auto rounded-full bg-green-100 px-2.5 py-0.5 text-xs font-bold text-green-800">✓ Sent a form</span>
                    : <span className="ml-auto rounded-full bg-mist px-2.5 py-0.5 text-xs font-bold text-slate">Did not send a form</span>}
                </div>
                <ol className="mt-3 space-y-1.5 border-l-2 border-line pl-4">
                  {(j.steps ?? []).map((s, i) => {
                    const st = stepStyle(s.type);
                    return (
                      <li key={i} className="relative text-sm">
                        <span className={`absolute -left-[1.3rem] top-1.5 h-2.5 w-2.5 rounded-full ${st.dot}`} aria-hidden="true" />
                        <span className="mr-2 inline-block w-16 text-xs text-slate">{time(s.t)}</span>
                        <span className={st.text}>{describe(s)}</span>
                      </li>
                    );
                  })}
                </ol>
              </li>
            ))}
          </ul>
          {pages > 1 && (
            <nav aria-label="Pages" className="mt-6 flex items-center justify-center gap-3 text-sm">
              {page > 1 ? <Link href={link({ page: page - 1 })} className="btn-line">‹ Newer</Link> : <span className="btn-line opacity-40">‹ Newer</span>}
              <span className="text-slate">Page {page} of {pages}</span>
              {page < pages ? <Link href={link({ page: page + 1 })} className="btn-line">Older ›</Link> : <span className="btn-line opacity-40">Older ›</span>}
            </nav>
          )}
        </>
      )}

      <p className="mt-6 text-xs text-slate">
        Only this month can be viewed (each month's records are deleted after its report is emailed). No names, emails, phone numbers or what visitors type in forms are stored, and journeys are
        never linked to a quotation or enquiry. Someone who comes back on another day appears as a new visitor.
      </p>
    </>
  );
}
