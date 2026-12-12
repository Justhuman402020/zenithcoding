create table public.chat_drafts (
  user_id uuid not null,
  project_id uuid not null references public.projects(id) on delete cascade,
  content text not null default '',
  attachments jsonb not null default '[]'::jsonb,
  from_device text not null default '',
  updated_at timestamptz not null default now(),
  primary key (user_id, project_id)
);
create index chat_drafts_project_idx on public.chat_drafts(project_id);
alter table public.chat_drafts enable row level security;
create policy "own drafts select" on public.chat_drafts for select to authenticated using (user_id = (select auth.uid()));
create policy "own drafts insert" on public.chat_drafts for insert to authenticated with check (user_id = (select auth.uid()));
create policy "own drafts update" on public.chat_drafts for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "own drafts delete" on public.chat_drafts for delete to authenticated using (user_id = (select auth.uid()));