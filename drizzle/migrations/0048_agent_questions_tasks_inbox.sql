create table public.agent_questions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  project_id uuid not null references public.projects(id) on delete cascade,
  job_id uuid,
  header text not null,
  question text not null,
  options jsonb not null default '[]'::jsonb,
  multi boolean not null default false,
  status text not null default 'open' check (status in ('open','answered','closed')),
  answer text,
  created_at timestamptz not null default now(),
  answered_at timestamptz
);
create index agent_questions_project_idx on public.agent_questions (project_id, created_at desc);
create index agent_questions_user_idx on public.agent_questions (user_id);
alter table public.agent_questions enable row level security;
create policy "owner reads questions" on public.agent_questions for select to authenticated using (user_id = (select auth.uid()));
create policy "owner updates questions" on public.agent_questions for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create table public.project_tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  project_id uuid not null references public.projects(id) on delete cascade,
  title text not null,
  status text not null default 'open' check (status in ('open','waiting','done')),
  reason text,
  source_message text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index project_tasks_project_idx on public.project_tasks (project_id, updated_at desc);
create index project_tasks_user_idx on public.project_tasks (user_id);
alter table public.project_tasks enable row level security;
create policy "owner reads tasks" on public.project_tasks for select to authenticated using (user_id = (select auth.uid()));

create table public.agent_inbox (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  project_id uuid not null references public.projects(id) on delete cascade,
  job_id uuid,
  content text not null,
  attachments jsonb not null default '[]'::jsonb,
  mode text not null default 'queued' check (mode in ('now','queued')),
  position bigint not null default (extract(epoch from clock_timestamp()) * 1000)::bigint,
  status text not null default 'pending' check (status in ('pending','delivered','done','removed')),
  created_at timestamptz not null default now()
);
create index agent_inbox_project_idx on public.agent_inbox (project_id, status, position);
create index agent_inbox_job_idx on public.agent_inbox (job_id, status, position);
create index agent_inbox_user_idx on public.agent_inbox (user_id);
alter table public.agent_inbox enable row level security;
create policy "owner reads inbox" on public.agent_inbox for select to authenticated using (user_id = (select auth.uid()));

alter table public.chat_messages add column if not exists suggestions jsonb;
alter table public.chat_jobs add column if not exists stop_requested boolean not null default false;