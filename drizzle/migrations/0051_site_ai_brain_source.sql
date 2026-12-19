ALTER TABLE public.project_ai_settings
  ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'cloudflare',
  ADD COLUMN IF NOT EXISTS brain_credential_id uuid;
ALTER TABLE public.project_ai_settings DROP CONSTRAINT IF EXISTS project_ai_settings_source_check;
ALTER TABLE public.project_ai_settings ADD CONSTRAINT project_ai_settings_source_check CHECK (source IN ('cloudflare','brain'));