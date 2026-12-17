ALTER TABLE public.projects ADD COLUMN IF NOT EXISTS backend_setup text NOT NULL DEFAULT 'done';
ALTER TABLE public.projects ALTER COLUMN backend_setup SET DEFAULT 'pending';
ALTER TABLE public.projects ADD CONSTRAINT projects_backend_setup_check CHECK (backend_setup IN ('pending','connected','skipped','done'));
ALTER TABLE public.projects ADD COLUMN IF NOT EXISTS needs_first_plan boolean NOT NULL DEFAULT false;
ALTER TABLE public.projects ALTER COLUMN needs_first_plan SET DEFAULT true;
ALTER TABLE public.project_secrets ADD COLUMN IF NOT EXISTS tested_at timestamptz;