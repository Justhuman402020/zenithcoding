ALTER TABLE public.chat_jobs ADD COLUMN IF NOT EXISTS tokens_in bigint NOT NULL DEFAULT 0, ADD COLUMN IF NOT EXISTS tokens_out bigint NOT NULL DEFAULT 0, ADD COLUMN IF NOT EXISTS cost_usd numeric NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS chat_jobs_agent_id_idx ON public.chat_jobs(agent_id) WHERE agent_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.agent_limits (
  user_id uuid NOT NULL DEFAULT auth.uid(),
  engine text NOT NULL CHECK (engine IN ('openrouter','openai','claude')),
  max_working int NOT NULL CHECK (max_working BETWEEN 1 AND 20),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, engine)
);
ALTER TABLE public.agent_limits ENABLE ROW LEVEL SECURITY;
CREATE POLICY "own limits read" ON public.agent_limits FOR SELECT TO authenticated USING (user_id = auth.uid());
CREATE POLICY "own limits insert" ON public.agent_limits FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid());
CREATE POLICY "own limits update" ON public.agent_limits FOR UPDATE TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
CREATE POLICY "own limits delete" ON public.agent_limits FOR DELETE TO authenticated USING (user_id = auth.uid());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.agent_limits TO authenticated;

CREATE OR REPLACE FUNCTION public.add_job_usage(_job uuid, _in bigint, _out bigint, _cost numeric)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path TO 'public' AS $$
  UPDATE public.chat_jobs SET tokens_in = tokens_in + GREATEST(COALESCE(_in,0),0), tokens_out = tokens_out + GREATEST(COALESCE(_out,0),0), cost_usd = cost_usd + GREATEST(COALESCE(_cost,0),0) WHERE id = _job;
$$;
REVOKE ALL ON FUNCTION public.add_job_usage(uuid, bigint, bigint, numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.add_job_usage(uuid, bigint, bigint, numeric) TO service_role;

CREATE OR REPLACE FUNCTION public.claim_build_agent(_user uuid, _engine text, _request_key text, _project uuid)
RETURNS public.build_agents
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE a public.build_agents; cap int; busy int;
BEGIN
  UPDATE public.build_agents b SET state = 'ready', current_request_key = NULL, current_project_id = NULL
  WHERE b.user_id = _user AND b.engine = _engine AND b.state = 'working'
    AND b.claimed_at < now() - interval '2 minutes'
    AND NOT EXISTS (SELECT 1 FROM public.chat_jobs j WHERE j.user_id = _user AND j.request_key = b.current_request_key AND j.status IN ('queued','running'))
    AND NOT EXISTS (SELECT 1 FROM public.agent_queue q WHERE q.request_key = b.current_request_key AND q.status = 'dispatched' AND q.created_at > now() - interval '2 minutes');
  SELECT max_working INTO cap FROM public.agent_limits WHERE user_id = _user AND engine = _engine;
  IF cap IS NOT NULL THEN
    SELECT count(*) INTO busy FROM public.build_agents WHERE user_id = _user AND engine = _engine AND state = 'working';
    IF busy >= cap THEN RETURN NULL; END IF;
  END IF;
  SELECT * INTO a FROM public.build_agents
  WHERE user_id = _user AND engine = _engine AND state = 'ready'
  ORDER BY slot LIMIT 1 FOR UPDATE SKIP LOCKED;
  IF a.id IS NULL THEN RETURN NULL; END IF;
  UPDATE public.build_agents SET state = 'working', current_request_key = _request_key, current_project_id = _project, claimed_at = now(), last_used_at = now()
  WHERE id = a.id RETURNING * INTO a;
  RETURN a;
END $$;
REVOKE ALL ON FUNCTION public.claim_build_agent(uuid, text, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_build_agent(uuid, text, text, uuid) TO service_role;