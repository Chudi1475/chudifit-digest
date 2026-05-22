import { z } from "zod";
import { tool, createSdkMcpServer } from "@anthropic-ai/claude-agent-sdk";
import { toZonedTime, fromZonedTime } from "date-fns-tz";
import { startOfWeek, endOfWeek, subWeeks, format } from "date-fns";

const API_KEY = process.env.WINDSOR_API_KEY ?? "";
const META_DS = process.env.WINDSOR_DATASOURCE_META ?? "facebook_ads";
const GOOGLE_DS = process.env.WINDSOR_DATASOURCE_GOOGLE ?? "google_ads";
const TZ = process.env.DIGEST_TIMEZONE ?? "America/Chicago";

function weekBounds(offset: number) {
  const now = toZonedTime(new Date(), TZ);
  const target = subWeeks(now, offset);
  const start = startOfWeek(target, { weekStartsOn: 0 });
  const end = endOfWeek(target, { weekStartsOn: 0 });
  return {
    startUtc: fromZonedTime(start, TZ),
    endUtc: fromZonedTime(end, TZ),
    label: `${format(start, "MMM d")} to ${format(end, "MMM d")}`,
    startDate: format(start, "yyyy-MM-dd"),
    endDate: format(end, "yyyy-MM-dd"),
  };
}

type Row = Record<string, string | number>;

async function fetchWindsor(
  datasource: string,
  startDate: string,
  endDate: string,
  fields: string[]
): Promise<Row[]> {
  const url = new URL("https://connectors.windsor.ai/all");
  url.searchParams.set("api_key", API_KEY);
  url.searchParams.set("date_preset", "custom");
  url.searchParams.set("date_from", startDate);
  url.searchParams.set("date_to", endDate);
  url.searchParams.set("fields", fields.join(","));
  url.searchParams.set("_renderer", "json");
  url.searchParams.set("connector", datasource);

  const res = await fetch(url);
  if (!res.ok) throw new Error(`windsor ${res.status} ${await res.text()}`);
  const body = (await res.json()) as { data?: Row[] };
  return body.data ?? [];
}

function sumNumeric(rows: Row[], key: string): number {
  return rows.reduce((sum, r) => {
    const v = r[key];
    if (typeof v === "number") return sum + v;
    if (typeof v === "string") {
      const n = parseFloat(v);
      return Number.isFinite(n) ? sum + n : sum;
    }
    return sum;
  }, 0);
}

export const windsorServer = createSdkMcpServer({
  name: "windsor",
  version: "1.0.0",
  tools: [
    tool(
      "ad_performance",
      "Meta + Google ad spend, impressions, clicks, leads, and computed CPL/CTR for a Sunday-Saturday week.",
      {
        offset: z.number().int().min(0).max(52),
      },
      async ({ offset }) => {
        const { startDate, endDate, label } = weekBounds(offset);

        const [meta, google] = await Promise.all([
          fetchWindsor(META_DS, startDate, endDate, [
            "spend",
            "impressions",
            "clicks",
            "leads",
          ]),
          fetchWindsor(GOOGLE_DS, startDate, endDate, [
            "cost",
            "impressions",
            "clicks",
            "conversions",
          ]),
        ]);

        const metaSpend = sumNumeric(meta, "spend");
        const metaImpr = sumNumeric(meta, "impressions");
        const metaClicks = sumNumeric(meta, "clicks");
        const metaLeads = sumNumeric(meta, "leads");

        const googleSpend = sumNumeric(google, "cost");
        const googleImpr = sumNumeric(google, "impressions");
        const googleClicks = sumNumeric(google, "clicks");
        const googleLeads = sumNumeric(google, "conversions");

        const totalSpend = metaSpend + googleSpend;
        const totalLeads = metaLeads + googleLeads;
        const cpl = totalLeads > 0 ? totalSpend / totalLeads : null;

        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                {
                  week: label,
                  meta: {
                    spend_usd: Math.round(metaSpend),
                    impressions: Math.round(metaImpr),
                    clicks: Math.round(metaClicks),
                    leads: Math.round(metaLeads),
                    cpl_usd:
                      metaLeads > 0 ? +(metaSpend / metaLeads).toFixed(2) : null,
                  },
                  google: {
                    spend_usd: Math.round(googleSpend),
                    impressions: Math.round(googleImpr),
                    clicks: Math.round(googleClicks),
                    leads: Math.round(googleLeads),
                    cpl_usd:
                      googleLeads > 0
                        ? +(googleSpend / googleLeads).toFixed(2)
                        : null,
                  },
                  total: {
                    spend_usd: Math.round(totalSpend),
                    leads: Math.round(totalLeads),
                    blended_cpl_usd: cpl ? +cpl.toFixed(2) : null,
                  },
                },
                null,
                2
              ),
            },
          ],
        };
      }
    ),
  ],
});
