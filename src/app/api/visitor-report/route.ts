import { NextResponse } from "next/server";
import { getAdminAccess } from "@/lib/adminAccess";
import { createAdminClient } from "@/lib/supabase/admin";
import { reportRecipients, sendVisitorReport } from "@/lib/visitorReport";
import { keptFrom } from "@/lib/visitorPeriods";
import { testInbox } from "@/lib/mailer";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** "Email this month's report" button in Admin → Website visitors: this month so far. Signed-in admins only. Deletes nothing. */
export async function POST() {
  if (!(await getAdminAccess())) return NextResponse.json({ ok: false, error: "Admins only" }, { status: 403 });
  const db = createAdminClient();
  if (!db) return NextResponse.json({ ok: false, error: "SUPABASE_SERVICE_ROLE_KEY is not set" }, { status: 500 });
  try {
    const r = await sendVisitorReport(db, keptFrom());
    return NextResponse.json({ ok: true, to: r.to, title: r.title, testInbox: testInbox() || null });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : String(e), to: reportRecipients() }, { status: 500 });
  }
}
