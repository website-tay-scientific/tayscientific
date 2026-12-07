import { NextResponse } from "next/server";
import { runMonthlyVisitorReport } from "@/lib/visitorReport";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * OPTIONAL backup for the monthly visitor report. The report is already sent automatically by the visitor counter
 * (the first visit after a month ends). If you also want a server cron job, call this daily with
 * "Authorization: Bearer <CRON_SECRET>". It sends last month's report only if it was not sent yet.
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return NextResponse.json({ ok: false }, { status: 401 });
  return NextResponse.json(await runMonthlyVisitorReport());
}
