-- run once in your supabase project: SQL editor > new query > paste > run.

create table if not exists digests (
  id uuid primary key default gen_random_uuid(),
  week_label text not null,
  body_md text not null,
  metrics jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists digests_week_idx on digests (week_label);
create index if not exists digests_created_idx on digests (created_at desc);

create table if not exists agent_runs (
  id uuid primary key default gen_random_uuid(),
  run_id text not null,
  status text not null check (status in ('ok', 'partial', 'failed')),
  duration_ms integer not null,
  input_tokens integer,
  output_tokens integer,
  notes text,
  created_at timestamptz not null default now()
);

create index if not exists agent_runs_created_idx on agent_runs (created_at desc);

alter table digests enable row level security;
alter table agent_runs enable row level security;

-- service role bypasses RLS, so no policies needed for the agent itself.
-- if you want to expose digests to a future dashboard, add a read policy here.
