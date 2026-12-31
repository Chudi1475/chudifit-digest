import { z } from "zod";
import { tool, createSdkMcpServer } from "@anthropic-ai/claude-agent-sdk";
import { toZonedTime, fromZonedTime } from "date-fns-tz";
import { startOfWeek, endOfWeek, subWeeks, format } from "date-fns";

const TOKEN = process.env.CALENDLY_API_TOKEN ?? "";
const USER_URI = process.env.CALENDLY_USER_URI ?? "";
const TZ = process.env.DIGEST_TIMEZONE ?? "America/Chicago";

type Event = {
  uri: string;
  status: "active" | "canceled";
  name: string;
  start_time: string;
  end_time: string;
  event_type: string;
  invitees_counter: { total: number; active: number; limit: number };
};

async function fetchEvents(start: Date, end: Date): Promise<Event[]> {
  const events: Event[] = [];
  let pageToken: string | undefined;
  do {
    const url = new URL("https://api.calendly.com/scheduled_events");
    url.searchParams.set("user", USER_URI);
    url.searchParams.set("min_start_time", start.toISOString());
    url.searchParams.set("max_start_time", end.toISOString());
    url.searchParams.set("count", "100");
    url.searchParams.set("status", "active");
    if (pageToken) url.searchParams.set("page_token", pageToken);

    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${TOKEN}` },
    });
    if (!res.ok) throw new Error(`calendly ${res.status} ${await res.text()}`);
    const body = (await res.json()) as {
      collection: Event[];
      pagination: { next_page_token?: string };
    };
    events.push(...body.collection);
    pageToken = body.pagination.next_page_token;
  } while (pageToken);

  return events;
}

async function fetchCanceledEvents(start: Date, end: Date): Promise<Event[]> {
  const url = new URL("https://api.calendly.com/scheduled_events");
  url.searchParams.set("user", USER_URI);
  url.searchParams.set("min_start_time", start.toISOString());
  url.searchParams.set("max_start_time", end.toISOString());
  url.searchParams.set("count", "100");
  url.searchParams.set("status", "canceled");

  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${TOKEN}` },
  });
  if (!res.ok) throw new Error(`calendly ${res.status} ${await res.text()}`);
  const body = (await res.json()) as { collection: Event[] };
  return body.collection;
}

function weekBounds(offset: number) {
  const now = toZonedTime(new Date(), TZ);
  const target = subWeeks(now, offset);
  const start = startOfWeek(target, { weekStartsOn: 0 });
  const end = endOfWeek(target, { weekStartsOn: 0 });
  return {
    startUtc: fromZonedTime(start, TZ),
    endUtc: fromZonedTime(end, TZ),
    label: `${format(start, "MMM d")} to ${format(end, "MMM d")}`,
  };
}

export const calendlyServer = createSdkMcpServer({
  name: "calendly",
  version: "1.0.0",
  tools: [
    tool(
      "sessions",
      "Sessions booked, held, canceled, and no-shows for a Sunday-Saturday week.",
      {
        offset: z.number().int().min(0).max(52),
      },
      async ({ offset }) => {
        const { startUtc, endUtc, label } = weekBounds(offset);
        const [active, canceled] = await Promise.all([
          fetchEvents(startUtc, endUtc),
          fetchCanceledEvents(startUtc, endUtc),
        ]);

        const now = new Date();
        const heldCount = active.filter(
          (e) => new Date(e.start_time) < now
        ).length;
        const upcomingCount = active.length - heldCount;

        const byType = active.reduce<Record<string, number>>((acc, e) => {
          acc[e.name] = (acc[e.name] ?? 0) + 1;
          return acc;
        }, {});

        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                {
                  week: label,
                  booked: active.length,
                  held: heldCount,
                  upcoming: upcomingCount,
                  canceled: canceled.length,
                  by_event_type: byType,
                },
                null,
                2
              ),
            },
          ],
        };
      }
    ),

    tool(
      "consult_funnel",
      "How many free consults booked vs. converted to paid in this week.",
      {
        offset: z.number().int().min(0).max(52),
      },
      async ({ offset }) => {
        const { startUtc, endUtc, label } = weekBounds(offset);
        const events = await fetchEvents(startUtc, endUtc);
        const consults = events.filter((e) =>
          (e.name ?? "").toLowerCase().includes("consult")
        );
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                {
                  week: label,
                  consults_booked: consults.length,
                  note: "join with stripe.revenue same-week to compute conversion",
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
