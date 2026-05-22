# architecture

## sequence

```mermaid
sequenceDiagram
    autonumber
    participant CI as GitHub Actions
    participant ORC as orchestrator
    participant SA as stripe-analyst
    participant CA as calendly-analyst
    participant ADS as ads-analyst
    participant W as digest-writer
    participant H as brand-rules hook
    participant SB as Supabase
    participant SL as Slack
    participant OT as Honeycomb (OTLP)

    CI->>ORC: cron Sun 21:00 CT
    ORC->>ORC: read CLAUDE.md + weekly-digest skill
    par parallel dispatch
        ORC->>SA: Task("offset=1")
        ORC->>CA: Task("offset=1")
        ORC->>ADS: Task("offset=1")
    end
    SA-->>ORC: JSON (revenue, refunds, mrr, churn)
    CA-->>ORC: JSON (booked, held, no-shows)
    ADS-->>ORC: JSON (spend, leads, cpl)
    Note over H: every tool result intercepted
    H-->>ORC: pass (no violations)
    ORC->>W: Task(bundle)
    W->>SB: previous_digest
    SB-->>W: last week's body
    W-->>ORC: final markdown
    ORC->>SB: save_digest(week, body, metrics)
    ORC->>SL: postDigest(week, body)
    ORC->>OT: spans, tokens, cost
```

## component map

```mermaid
graph TB
    subgraph "node 22 process"
        ORC[orchestrator<br/>src/agent.ts]
        SA[stripe-analyst]
        CA[calendly-analyst]
        ADS[ads-analyst]
        W[digest-writer]
        H[brand-rules hook]

        ORC -.dispatches.-> SA
        ORC -.dispatches.-> CA
        ORC -.dispatches.-> ADS
        ORC -.dispatches.-> W
        H -.intercepts every tool result.-> ORC
    end

    subgraph "in-process MCP servers"
        TS[stripe tools]
        TC[calendly tools]
        TW[windsor tools]
        TB[supabase tools]
    end

    SA --> TS
    CA --> TC
    ADS --> TW
    W --> TB

    subgraph "external"
        STR[(Stripe API)]
        CAL[(Calendly API)]
        WIN[(Windsor.ai)]
        SUP[(Supabase Postgres)]
        SLK[(Slack)]
        HON[(Honeycomb)]
    end

    TS --> STR
    TC --> CAL
    TW --> WIN
    TB --> SUP
    ORC --> SLK
    ORC --> HON

    CI[GitHub Actions<br/>Sun 21:00 CT] -.triggers.-> ORC
```

## context budget

the orchestrator does not see Stripe pagination details, Calendly response shapes, or Windsor.ai field names. each analyst owns its slice and emits only the final JSON. the writer never sees raw API responses, only the four JSON blocks. this is intentional: it keeps the writer's context focused on prose, which is what writers are good at.

| agent | what's in its context |
|---|---|
| orchestrator | CLAUDE.md, weekly-digest skill, sub-agent definitions (descriptions only) |
| stripe-analyst | its own .md instructions, three stripe tool schemas |
| calendly-analyst | its own .md instructions, two calendly tool schemas |
| ads-analyst | its own .md instructions, one windsor tool schema |
| digest-writer | its own .md instructions, the template, previous digest body |

each sub-agent context is < 4k tokens at steady state.

## failure modes

- **a tool returns an error**: surfaced inside the analyst's JSON under `errors[]`. the writer renders the gap explicitly. the digest is never silently incomplete.
- **brand-rules blocks a tool output**: the orchestrator gets a `block` decision with a reason, and the agent retries the prior turn with the violation note prepended. limited to maxTurns.
- **stripe returns paginated 5xx mid-fetch**: stripe sdk retries 3x with backoff (`maxNetworkRetries: 3` in `src/tools/stripe.ts`). if it still fails, surfaced as an analyst error.
- **slack post fails**: the digest is already saved to supabase. the next run will not double-post; the cron is idempotent per-week via the `digests.week_label` index.

## what's intentionally not here

- **a job queue**: the cron fires once per week. queueing is overkill.
- **a vector store**: digests are short and not retrieved by semantic similarity. plain postgres + a label index is enough.
- **a frontend**: the deliverable is a slack message and a database row. anything more is scope creep until phase 2's dashboard.
