import "dotenv/config";
import { runAgent } from "./agent.ts";
import { postDigest } from "./slack.ts";
import { format } from "date-fns";
import { toZonedTime } from "date-fns-tz";

const TZ = process.env.DIGEST_TIMEZONE ?? "America/Chicago";

const PROMPT = `
produce the weekly digest for last week (offset=1).

dispatch these in parallel via the Task tool, one sub-agent per call:
  - stripe-analyst
  - calendly-analyst
  - ads-analyst

once all three return, invoke digest-writer with the combined bundle and the template at templates/digest.md.

after the writer returns markdown, persist it via supabase.save_digest with metrics_json containing every raw number you used. emit the final markdown body as your last message, nothing else.
`.trim();

async function main() {
  const start = Date.now();
  const local = toZonedTime(new Date(), TZ);
  const runLabel = format(local, "yyyy-MM-dd HH:mm zzz");

  console.log(`[digest] starting run at ${runLabel}`);
  const body = await runAgent(PROMPT, { maxTurns: 60 });
  const duration = Date.now() - start;
  console.log(`[digest] agent finished in ${duration}ms`);

  const weekRangeMatch = body.match(/week of ([^\n]+)/i);
  const weekLabel = weekRangeMatch?.[1]?.trim() ?? "last week";

  await postDigest(weekLabel, body);
  console.log(`[digest] posted to slack`);
}

main().catch((err) => {
  console.error("[digest] failed:", err);
  process.exit(1);
});
