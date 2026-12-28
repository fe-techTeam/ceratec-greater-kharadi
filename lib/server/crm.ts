import "server-only";

type LeadFields = Record<string, string>;

const MAX_ATTEMPTS = 3;
const TIMEOUT_MS = 10_000;

/** utm_source patterns for each CRM source; the first match wins. To support a new ad channel, add it here. */
const SOURCE_RULES: [RegExp, string][] = [
  [/taboola/, "website"],
  [/instagram|\big\b/, "instagram"],
  [/facebook|meta|\bfb\b/, "facebook"],
  [/google|adwords|youtube|demand ?gen|\bgdn\b/, "google"],
];

/** The CRM accepts only facebook, instagram, google or website, and uses it to pick the team queue. */
function crmSource(lead: LeadFields) {
  // "fb_ads" and "Demand-Gen" become "fb ads" and "demand gen".
  const utm = (lead.utm_source ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ");
  const rule = SOURCE_RULES.find(([pattern]) => pattern.test(utm));
  if (rule) return rule[1];
  if (lead.gclid) return "google";
  if (lead.fbclid) return "facebook";
  return "website";
}

/** Form answers the CRM has no field for, as one remark for the sales team. */
function crmMessage(lead: LeadFields) {
  return [
    lead.intent === "site visit" && "Wants a site visit",
    lead.visit_date && `Preferred visit date: ${lead.visit_date}`,
    lead.config && `Configuration: ${lead.config}`,
    lead.variant && `Variant: ${lead.variant}`,
    lead.token && `Early advantage: ${lead.token}`,
    lead.source && `Form: ${lead.source}`,
  ]
    .filter(Boolean)
    .join(" | ");
}

const crmPayload = (lead: LeadFields) => ({
  name: lead.name,
  phone: lead.phone,
  email: lead.email,
  source: crmSource(lead),
  message: crmMessage(lead),
  utm_source: lead.utm_source,
  utm_campaign: lead.utm_campaign,
  utm_medium: lead.utm_medium,
  utm_display: lead.utm_display,
  utm_term: lead.utm_term,
  gclid: lead.gclid,
  fbclid: lead.fbclid,
});

export const isCrmConfigured = () => Boolean(process.env.LEAD_WEBHOOK_URL && process.env.LEAD_WEBHOOK_TOKEN);

/**
 * Sends one lead to the Ceratec CRM and returns whether it was accepted. Never throws.
 * Timeouts, network errors and 5xx are retried; the CRM ignores duplicates.
 */
export async function sendLeadToCrm(lead: LeadFields): Promise<boolean> {
  const { LEAD_WEBHOOK_URL: url, LEAD_WEBHOOK_TOKEN: token } = process.env;
  if (!url || !token) return false;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    // Wait 1s before the second attempt and 2s before the third.
    if (attempt > 1) await new Promise((resolve) => setTimeout(resolve, (attempt - 1) * 1000));
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Webhook-Token": token },
        body: JSON.stringify(crmPayload(lead)),
        redirect: "manual", // Following a redirect could drop the body or leak the token.
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (res.ok) return true;
      console.error(`CRM responded ${res.status} (attempt ${attempt})`, (await res.text()).slice(0, 300));
      if (res.status < 500) return false;
    } catch (error) {
      console.error(`CRM request failed (attempt ${attempt})`, error);
    }
  }
  return false;
}
