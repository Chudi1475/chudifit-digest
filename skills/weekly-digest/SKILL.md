---
name: weekly-digest
description: Run the full ChudiFit weekly digest pipeline. Use this when the user asks for "the weekly digest", "last week's numbers", or "run digest for week X". Dispatches stripe-analyst, calendly-analyst, and ads-analyst in parallel, then composes via digest-writer and saves to Supabase.
---

# weekly-digest skill

## when to invoke
- user says "weekly digest", "the digest", "last week's numbers"
- a scheduled run starts (via `npm run digest`)
- user references a specific week by date range

## procedure
1. resolve the target week:
   - if the user said "last week", use offset=1
   - if they said "two weeks ago", use offset=2
   - if they gave a date, compute offset from current Sunday
2. dispatch in parallel via the Task tool:
   - `Task(stripe-analyst, "produce numbers for offset=N")`
   - `Task(calendly-analyst, "produce numbers for offset=N")`
   - `Task(ads-analyst, "produce numbers for offset=N")`
3. wait for all three to return JSON
4. invoke `Task(digest-writer, <bundle>)`
5. save the resulting markdown via `mcp__supabase__save_digest`
6. emit the markdown as your final assistant message

## tips
- the three analysts are independent — always dispatch in parallel, never serially
- if any analyst returns an error, still run the writer with the partial bundle. the writer will surface the gap.
- the writer reads the template each time. do not inline the template into the prompt.

## anti-patterns
- do not call the underlying MCP tools (`mcp__stripe__revenue`, etc.) directly from the orchestrator. always go through the analyst sub-agents. they encapsulate the multi-tool fetch + delta math.
- do not paraphrase the digest before emitting. the writer's output is the final form.
