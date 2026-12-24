CREATE TABLE public.reclone_tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  site_url text NOT NULL,
  login_host text,
  status text NOT NULL DEFAULT 'new',
  login_fields jsonb NOT NULL DEFAULT '[]'::jsonb,
  hint text,
  steps jsonb NOT NULL DEFAULT '[]'::jsonb,
  manifest jsonb NOT NULL DEFAULT '{}'::jsonb,
  brief text,
  error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX reclone_tasks_project_idx ON public.reclone_tasks(project_id, created_at DESC);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.reclone_tasks TO authenticated;
GRANT ALL ON public.reclone_tasks TO service_role;
ALTER TABLE public.reclone_tasks ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owner reads own reclone tasks" ON public.reclone_tasks FOR SELECT TO authenticated USING ((select auth.uid()) = user_id);
CREATE POLICY "Owner creates own reclone tasks" ON public.reclone_tasks FOR INSERT TO authenticated WITH CHECK ((select auth.uid()) = user_id AND EXISTS (SELECT 1 FROM public.projects p WHERE p.id = project_id AND p.user_id = (select auth.uid())));
CREATE POLICY "Owner deletes own reclone tasks" ON public.reclone_tasks FOR DELETE TO authenticated USING ((select auth.uid()) = user_id);

CREATE TABLE public.reclone_sessions (
  task_id uuid PRIMARY KEY REFERENCES public.reclone_tasks(id) ON DELETE CASCADE,
  sandbox_id text NOT NULL,
  sandbox_host text NOT NULL,
  sandbox_token text,
  expires_at timestamptz NOT NULL
);
GRANT ALL ON public.reclone_sessions TO service_role;
ALTER TABLE public.reclone_sessions ENABLE ROW LEVEL SECURITY;