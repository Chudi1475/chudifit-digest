import Stripe from "stripe";
import { z } from "zod";
import { tool, createSdkMcpServer } from "@anthropic-ai/claude-agent-sdk";
import { toZonedTime, fromZonedTime } from "date-fns-tz";
import { startOfWeek, endOfWeek, subWeeks, format } from "date-fns";

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY ?? "", {
  apiVersion: "2024-10-28.acacia" as Stripe.LatestApiVersion,
  maxNetworkRetries: 3,
});

const TZ = process.env.DIGEST_TIMEZONE ?? "America/Chicago";

function weekBounds(reference: Date, offset = 0) {
  const local = toZonedTime(reference, TZ);
  const target = subWeeks(local, offset);
  const start = startOfWeek(target, { weekStartsOn: 0 });
  const end = endOfWeek(target, { weekStartsOn: 0 });
  return {
    startUtc: fromZonedTime(start, TZ),
    endUtc: fromZonedTime(end, TZ),
    label: `${format(start, "MMM d")} to ${format(end, "MMM d")}`,
  };
}

async function listChargesBetween(start: Date, end: Date) {
  const charges: Stripe.Charge[] = [];
  for await (const charge of stripe.charges.list({
    created: {
      gte: Math.floor(start.getTime() / 1000),
      lte: Math.floor(end.getTime() / 1000),
    },
    limit: 100,
  })) {
    charges.push(charge);
  }
  return charges;
}

export const stripeServer = createSdkMcpServer({
  name: "stripe",
  version: "1.0.0",
  tools: [
    tool(
      "revenue",
      "Get gross revenue, refunds, and net revenue for a Sunday-Saturday week. Use offset=0 for the current week, 1 for last week, 2 for two weeks ago, etc.",
      {
        offset: z
          .number()
          .int()
          .min(0)
          .max(52)
          .describe("how many weeks before the current week"),
      },
      async ({ offset }) => {
        const { startUtc, endUtc, label } = weekBounds(new Date(), offset);
        const charges = await listChargesBetween(startUtc, endUtc);

        const successful = charges.filter(
          (c) => c.status === "succeeded" && !c.refunded
        );
        const gross = successful.reduce((sum, c) => sum + c.amount, 0);
        const refundCents = charges.reduce(
          (sum, c) => sum + (c.amount_refunded ?? 0),
          0
        );

        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                {
                  week: label,
                  gross_usd: Math.round(gross / 100),
                  refunds_usd: Math.round(refundCents / 100),
                  net_usd: Math.round((gross - refundCents) / 100),
                  charge_count: successful.length,
                  refund_count: charges.filter((c) => c.amount_refunded > 0)
                    .length,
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
      "subscriptions_active",
      "Count currently active subscriptions and their MRR. Returns absolute value, not a delta.",
      {},
      async () => {
        const subs: Stripe.Subscription[] = [];
        for await (const sub of stripe.subscriptions.list({
          status: "active",
          limit: 100,
        })) {
          subs.push(sub);
        }
        const mrrCents = subs.reduce((sum, sub) => {
          const item = sub.items.data[0];
          if (!item) return sum;
          const amount = item.price.unit_amount ?? 0;
          const interval = item.price.recurring?.interval;
          const intervalCount = item.price.recurring?.interval_count ?? 1;
          const monthly =
            interval === "year"
              ? amount / 12 / intervalCount
              : interval === "week"
                ? (amount * 52) / 12 / intervalCount
                : amount / intervalCount;
          return sum + monthly * (item.quantity ?? 1);
        }, 0);

        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                {
                  active_subscriptions: subs.length,
                  mrr_usd: Math.round(mrrCents / 100),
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
      "churn",
      "Find subscriptions that canceled in a given week (offset = weeks back from current).",
      {
        offset: z.number().int().min(0).max(52),
      },
      async ({ offset }) => {
        const { startUtc, endUtc, label } = weekBounds(new Date(), offset);
        const events: Stripe.Event[] = [];
        for await (const event of stripe.events.list({
          type: "customer.subscription.deleted",
          created: {
            gte: Math.floor(startUtc.getTime() / 1000),
            lte: Math.floor(endUtc.getTime() / 1000),
          },
          limit: 100,
        })) {
          events.push(event);
        }
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                {
                  week: label,
                  churned_count: events.length,
                  customers: events.map((e) => {
                    const sub = e.data.object as Stripe.Subscription;
                    return {
                      customer_id: sub.customer,
                      canceled_at: sub.canceled_at,
                    };
                  }),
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
