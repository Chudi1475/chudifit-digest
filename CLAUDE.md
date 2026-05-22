# chudifit weekly digest agent

## what this project is
A multi-agent system that pulls last-week business numbers from Stripe, Calendly, Windsor.ai (Meta + Google ads), and Supabase, then composes a Sunday-evening digest delivered to Slack. Runs on a GitHub Actions cron every Sunday at 9 PM Central. Each run is traced via OpenTelemetry.

## who reads this
The orchestrator agent (entry point: `src/agent.ts`) and any sub-agent spawned from `.claude/agents/`. Sub-agents inherit this file but also have their own scoped instructions in their markdown.

## domain rules (non-negotiable)
1. Period definition: a "week" is Sunday 00:00 CT through Saturday 23:59 CT. Never Monday-Sunday. The pay schedule and reporting cadence are biweekly Sun-Sat — keep this aligned.
2. Timezone: all dates resolved in America/Chicago. Stripe and Calendly both return UTC — convert at the boundary, never in the prompt.
3. Currency: USD only. No cents in the digest output (round to nearest dollar).
4. Client privacy: never put a client's full name in any Slack message or external log. Use first name + last initial.
5. No fabrication: if a tool returns zero rows or an error, the digest says so. Do not invent revenue or sessions to make a number look plausible.

## brand voice
- lowercase, casual, short sentences
- no em dashes anywhere (the `brand-rules` hook will block any tool result containing one)
- no exclamation points
- no AI / Claude / Anthropic attribution in any output
- numbers first, narrative second
- comparisons to prior week framed as "+12%" or "down 4%", never "increased significantly"

## sub-agent map
- `stripe-analyst` — pulls revenue, refunds, mrr deltas
- `calendly-analyst` — sessions booked, sessions held, cancellations, no-shows
- `ads-analyst` — Meta + Google spend, CPL, ROAS via Windsor.ai
- `digest-writer` — composes the final markdown using the four numbers + the digest template

The orchestrator runs the first three in parallel, then hands the bundle to the writer.

## tool selection guidance
- For any "what was X last week" question, prefer the dedicated tool (`stripe.revenue`, `calendly.sessions`, etc.) over `bash` or `WebFetch`.
- The `supabase.save_digest` tool is the only sanctioned way to persist a digest. Do not write JSON files.
- Never call `bash` with destructive flags. The permission layer blocks `rm -rf`, `git push -f`, `DROP TABLE`.

## output contract
The final digest must:
- fit in a single Slack message (< 4000 chars after markdown stripping)
- start with the week range, e.g. "week of may 11 to may 17"
- include exactly five sections: revenue, sessions, ads, clients-at-risk, next-week-focus
- end with one sentence framing what to do this week, not last week

## files of interest
- `src/agent.ts` — orchestrator entry
- `src/tools/` — custom MCP tools (in-process)
- `src/hooks/brand-rules.ts` — PostToolUse hook that blocks em dashes and AI attribution
- `templates/digest.md` — the only sanctioned output shape
- `skills/weekly-digest/SKILL.md` — invokable skill for ad-hoc digest runs
- `.claude/agents/` — sub-agent definitions

## development notes
- node 22, tsx for execution. Avoid bun-specific apis so this runs in CI without changes.
- All custom tools are in-process MCP servers (`createSdkMcpServer`). Do not spin up a separate process unless absolutely necessary — adds startup latency to the cron job.
- For local debugging: `npm run agent` then ask "give me last week's digest". For the prod path: `npm run digest`.
