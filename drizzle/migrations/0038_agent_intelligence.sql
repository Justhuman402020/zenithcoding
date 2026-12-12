CREATE TABLE public.agent_telemetry_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  project_id uuid,
  trace_id text,
  kind text NOT NULL,
  workflow text,
  provider text,
  model text,
  tool text,
  status text NOT NULL DEFAULT 'ok',
  duration_ms integer,
  input_tokens integer,
  output_tokens integer,
  cost_usd numeric(12,6),
  cost_source text,
  error text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX agent_telemetry_events_user_time ON public.agent_telemetry_events (user_id, created_at DESC);
CREATE INDEX agent_telemetry_events_project ON public.agent_telemetry_events (project_id, created_at DESC);
ALTER TABLE public.agent_telemetry_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owners read their telemetry" ON public.agent_telemetry_events FOR SELECT TO authenticated USING (auth.uid() = user_id);
GRANT SELECT ON public.agent_telemetry_events TO authenticated;
GRANT ALL ON public.agent_telemetry_events TO service_role;

CREATE TABLE public.agent_intel_settings (
  user_id uuid PRIMARY KEY,
  serena_enabled boolean NOT NULL DEFAULT true,
  morph_enabled boolean NOT NULL DEFAULT true,
  morph_model text NOT NULL DEFAULT 'morph-v3-fast',
  langfuse_enabled boolean NOT NULL DEFAULT true,
  capture_content boolean NOT NULL DEFAULT false,
  no_progress_pause_minutes integer NOT NULL DEFAULT 5,
  max_task_usd numeric(10,4),
  max_project_usd numeric(10,4),
  max_provider_usd numeric(10,4),
  max_repair_rounds integer,
  max_duration_minutes integer,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.agent_intel_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owners read their intel settings" ON public.agent_intel_settings FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "Owners insert their intel settings" ON public.agent_intel_settings FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Owners update their intel settings" ON public.agent_intel_settings FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
GRANT SELECT, INSERT, UPDATE ON public.agent_intel_settings TO authenticated;
GRANT ALL ON public.agent_intel_settings TO service_role;