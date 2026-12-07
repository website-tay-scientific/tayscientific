import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  BROWSER_ACTIONS, cleanPath, cleanSearch, cleanSlug, clientIp, deviceOf, isBot, isStaffRequest, recordVisitAction, sourceOf, visitorCode,
} from "@/lib/visits";
import { maybeRunMonthlyVisitorReport } from "@/lib/visitorReport";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ok = () => new NextResponse(null, { status: 204 });

/**
 * Counts page views and visitor actions for the admin "Website visitors" page. Called by the website itself (VisitTracker).
 * Always answers "204 No Content" quickly, whatever happens, so it never slows the website down.
 *  - page view:  { path, first, referrer }
 *  - action:     { action: "add_to_cart" | "whatsapp" | "phone" | "email" | "search", label, path }
 * Form submissions (quotation, enquiry...) are NOT accepted here: the form routes record them, so they cannot be faked.
 */
export async function POST(req: Request) {
  try {
    const site = req.headers.get("sec-fetch-site");
    if (site && site !== "same-origin") return ok();       // only from our own pages
    const ua = req.headers.get("user-agent") ?? "";
    if (isBot(ua)) return ok();
    const body = await req.json().catch(() => ({}));

    // An action
    if (typeof body.action === "string") {
      const action = BROWSER_ACTIONS.find((a) => a === body.action);
      if (!action) return ok();
      const label = action === "search" ? cleanSearch(body.label) : action === "add_to_cart" ? cleanSlug(body.label) : null;
      if ((action === "search" || action === "add_to_cart") && !label) return ok();
      await recordVisitAction(req, action, label, cleanPath(body.path));
      return ok();
    }

    // A page view
    const path = cleanPath(body.path);
    if (!path || (await isStaffRequest(req))) return ok();
    const db = createAdminClient();
    const secret = process.env.CHECK_SERVICE_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || "";
    if (!db || !secret) return ok();
    const source = body.first === true ? sourceOf(body.referrer, req.headers.get("host") ?? "") : null;
    const { error } = await db.rpc("record_page_view", {
      p_path: path, p_visitor: visitorCode(clientIp(req.headers), ua, secret), p_device: deviceOf(ua), p_source: source ?? "",
    });
    if (error) console.error("Visitor counter: run supabase-new-project-9-visitor-stats.sql", error.message);
    else maybeRunMonthlyVisitorReport();   // when a month has ended, email its report (once) in the background
  } catch (e) {
    console.error("Visitor counter:", e);
  }
  return ok();
}
