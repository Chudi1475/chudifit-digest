# chudifit-digest

production multi-agent system on the Claude Agent SDK that automates weekly KPI reporting for a fitness coaching business.

four sub-agents pull from Stripe, Calendly, Windsor.ai (Meta + Google ads), and Supabase in parallel. a writer sub-agent composes a digest using a markdown template, lifecycle hooks enforce brand voice (no em dashes, no AI attribution, no exclamation points), and the orchestrator persists the result to Supabase and posts it to Slack. runs on a GitHub Actions cron every Sunday at 9 PM Central. every run is traced through OpenTelemetry.

## architecture

```
        ┌──────────── orchestrator (src/agent.ts) ─────────────┐
        │                                                       │
        │   parallel dispatch via the Task tool                 │
        │                                                       │
        ▼                                                       ▼
 ┌──────────────┐   ┌──────────────┐   ┌──────────────┐   ┌──────────────┐
 │stripe-analyst│   │calendly-     │   │ads-analyst   │   │digest-writer │
 │              │   │analyst       │   │              │   │              │
 │mcp__stripe__*│   │mcp__calendly │   │mcp__windsor  │   │Read + tmpl   │
 └──────┬───────┘   └──────┬───────┘   └──────┬───────┘   └──────┬───────┘
        │                  │                  │                  │
        └──────────────────┴──────────────────┘                  │
                            │ JSON bundle                        │
                            └────────────────────────────────────┘
                                                                 │
                                                                 ▼
                                                ┌─────────────────────────┐
                                                │ supabase.save_digest    │
                                                │ slack.postDigest        │
                                                └─────────────────────────┘

  hooks run on every tool result:
    PostToolUse  -> brand-rules (block em dashes, AI attribution, hype)
    UserPrompt   -> inject brand voice reminder

  observability: every span exported to honeycomb via OTLP
```

(see [ARCHITECTURE.md](ARCHITECTURE.md) for the mermaid version.)

## what it does, end to end

1. cron fires Sunday 9 PM CT
2. orchestrator reads `CLAUDE.md` (the project's playbook) and the `weekly-digest` skill
3. dispatches stripe / calendly / ads analysts in parallel via the Task tool
4. each analyst calls its in-process MCP server (stripe.revenue, calendly.sessions, windsor.ad_performance), does delta math against the prior week, returns a JSON block
5. digest-writer reads `templates/digest.md` and the previous digest from Supabase, composes the final markdown
6. brand-rules hook intercepts every tool result. if any output contains an em dash, AI attribution, or banned hype words, the hook blocks the turn and forces a rewrite.
7. orchestrator persists the digest via `supabase.save_digest` and posts to Slack
8. OpenTelemetry exports every span (input tokens, output tokens, cost, duration) to Honeycomb

## quick start

```bash
git clone https://github.com/Chudi1475/chudifit-digest
cd chudifit-digest
npm install
cp .env.example .env   # fill in keys

# one-time supabase setup
psql "$SUPABASE_DB_URL" -f supabase/schema.sql

# local health check
npm run agent -- "confirm each tool server is reachable"

# run the full digest pipeline for last week
npm run digest
```

## env vars

see [.env.example](.env.example). minimal set to get running:
- `ANTHROPIC_API_KEY`
- `STRIPE_SECRET_KEY` (test mode works for local)
- `CALENDLY_API_TOKEN`, `CALENDLY_USER_URI`
- `WINDSOR_API_KEY`
- `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`
- `SLACK_BOT_TOKEN`, `SLACK_CHANNEL_ID`

optional:
- `OTEL_EXPORTER_OTLP_ENDPOINT` + `OTEL_EXPORTER_OTLP_HEADERS` for tracing

## deploying

push to a GitHub repo, then add every env var above as a repo secret. the workflow at `.github/workflows/weekly-digest.yml` will run on the schedule. trigger a manual run from the Actions tab using `workflow_dispatch` to verify.

## project layout

```
src/
  agent.ts          orchestrator entry, wires sdk + tools + hooks
  run-digest.ts     production cron entry; calls runAgent + posts to slack
  tools/
    stripe.ts       revenue, subscriptions_active, churn
    calendly.ts     sessions, consult_funnel
    windsor.ts      ad_performance (meta + google)
    supabase.ts     save_digest, previous_digest, log_run
  hooks/
    brand-rules.ts  PostToolUse blocker + UserPromptSubmit reminder
  slack.ts          slack delivery
  telemetry.ts      otel sdk init + withSpan helper

.claude/agents/     four sub-agents (filesystem markdown, sdk auto-loads)
skills/weekly-digest/SKILL.md   user-invokable skill
templates/digest.md             the only sanctioned output shape
supabase/schema.sql             one-time db setup
.github/workflows/              weekly cron + manual dispatch
CLAUDE.md                       project playbook the orchestrator reads
```

## why this stack

- **claude agent sdk** because the orchestrator + sub-agent pattern + filesystem playbook (CLAUDE.md, agents, skills) is the cleanest way to encode domain knowledge alongside code. sub-agents inherit the project context but get isolated contexts of their own, which keeps the writer focused on prose without dragging stripe pagination details into its prompt.
- **in-process MCP servers** (`createSdkMcpServer`) because spinning up a separate process per tool adds ~200ms of startup per run. for a Sunday cron that's fine; for the future real-time use case it matters.
- **PostToolUse hooks** for brand voice because doing it at the prompt level is unreliable. the hook is deterministic, fast, and lets the orchestrator keep its prompt focused on the task instead of the style guide.
- **opentelemetry** instead of console logging so cost-per-run and which sub-agent stalls are queryable, not buried in stdout.

## what to look at if you're reviewing this

- [src/agent.ts](src/agent.ts) — how the SDK is wired (mcpServers, hooks, settingSources, systemPrompt.append).
- [.claude/agents/digest-writer.md](.claude/agents/digest-writer.md) — sub-agent definition as filesystem markdown.
- [src/hooks/brand-rules.ts](src/hooks/brand-rules.ts) — the PostToolUse blocker. small file, demonstrates the hook contract.
- [skills/weekly-digest/SKILL.md](skills/weekly-digest/SKILL.md) — the only public surface; everything else is internals.

## roadmap

- [x] phase 1: production digest, slack delivery, otel
- [ ] phase 2: client adherence agent (sibling repo: `chudifit-adherence`)
- [ ] phase 3: replace JSON bundle handoff with code execution (programmatic tool calling) for the analyst layer
