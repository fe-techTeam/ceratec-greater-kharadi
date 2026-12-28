import { after } from "next/server";
import { isCrmConfigured, sendLeadToCrm } from "@/lib/server/crm";
import { isDatabaseConfigured } from "@/lib/server/db";
import { insertLead, markLeadForwarded } from "@/lib/server/leads";

const ALLOWED_FIELDS = [
  "name",
  "phone",
  "email",
  "config",
  "variant",
  "token",
  "intent",
  "visit_date",
  "consent",
  "source",
  "page",
  "gclid",
  "fbclid",
];

const MAX_LENGTH = 500;

/** Leaves room for the CRM retries, which run after the response. */
export const maxDuration = 60;

/** Receives leads from the landing page forms, stores them for the admin panel and forwards them to the Ceratec CRM. */
export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ ok: false, error: "invalid_json" }, { status: 400 });
  }
  if (!body || typeof body !== "object") {
    return Response.json({ ok: false, error: "invalid_body" }, { status: 400 });
  }

  const lead: Record<string, string> = {};
  for (const [key, value] of Object.entries(body)) {
    if (typeof value !== "string") continue;
    if (!ALLOWED_FIELDS.includes(key) && !key.startsWith("utm_")) continue;
    lead[key] = value.trim().slice(0, MAX_LENGTH);
  }

  if ((lead.name ?? "").length < 2 || !/^[6-9]\d{9}$/.test(lead.phone ?? "") || !lead.consent) {
    return Response.json({ ok: false, error: "invalid_fields" }, { status: 422 });
  }

  const databaseConfigured = isDatabaseConfigured();
  const crmConfigured = isCrmConfigured();
  if (!crmConfigured) console.warn("CRM is not configured; lead was not sent to it.");
  if (!databaseConfigured && !crmConfigured) return Response.json({ ok: true, stored: false });

  let leadId: string | null = null;
  if (databaseConfigured) {
    try {
      leadId = await insertLead(lead);
    } catch (error) {
      console.error("Saving lead failed", error);
    }
  }

  // Saved: respond now and send to the CRM in the background.
  if (leadId) {
    if (crmConfigured) after(() => forwardLead(leadId, lead));
    return Response.json({ ok: true, stored: true });
  }

  // Not saved: the CRM is the only copy, so the visitor sees an error if it fails too.
  if (await sendLeadToCrm(lead)) return Response.json({ ok: true, stored: false });
  return Response.json({ ok: false, error: "save_failed" }, { status: 502 });
}

async function forwardLead(id: string, lead: Record<string, string>) {
  if (!(await sendLeadToCrm(lead))) {
    console.error(`Lead ${id} was not accepted by the CRM`);
    return;
  }
  try {
    await markLeadForwarded(id);
  } catch (error) {
    console.error("Marking lead forwarded failed", error);
  }
}
