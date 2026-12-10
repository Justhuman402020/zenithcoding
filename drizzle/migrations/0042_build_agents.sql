CREATE TABLE public.build_agents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  engine text NOT NULL CHECK (engine IN ('openrouter','openai','claude')),
  provider_id text,
  model text NOT NULL,
  label text,
  slot int NOT NULL,
  state text NOT NULL DEFAULT 'ready' CHECK (state IN ('ready','working','paused')),
  paused_reason text,
  current_request_key text,
  current_project_id uuid,
  claimed_at timestamptz,
  last_used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX build_agents_slot_idx ON public.build_agents(user_id, engine, slot);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.build_agents TO authenticated;
GRANT ALL ON public.build_agents TO service_role;
ALTER TABLE public.build_agents ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owner manages own agents" ON public.build_agents FOR ALL TO authenticated USING ((select auth.uid()) = user_id) WITH CHECK ((select auth.uid()) = user_id);

CREATE TABLE public.agent_queue (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  engine text NOT NULL CHECK (engine IN ('openrouter','openai','claude')),
  request_key text NOT NULL UNIQUE,
  prompt text NOT NULL,
  attempt int NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting','dispatched','cancelled')),
  agent_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX agent_queue_wait_idx ON public.agent_queue(user_id, engine, status, created_at);
GRANT SELECT, DELETE ON public.agent_queue TO authenticated;
GRANT UPDATE (status) ON public.agent_queue TO authenticated;
GRANT ALL ON public.agent_queue TO service_role;
ALTER TABLE public.agent_queue ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owner reads own queue" ON public.agent_queue FOR SELECT TO authenticated USING ((select auth.uid()) = user_id);
CREATE POLICY "Owner cancels own waiting work" ON public.agent_queue FOR UPDATE TO authenticated USING ((select auth.uid()) = user_id AND status = 'waiting') WITH CHECK (status = 'cancelled');
CREATE POLICY "Owner deletes own queue rows" ON public.agent_queue FOR DELETE TO authenticated USING ((select auth.uid()) = user_id);

ALTER TABLE public.chat_jobs ADD COLUMN agent_id uuid;

-- Lowest free slot of one engine, locked so two requests never get the same agent.
-- An agent whose job is no longer queued/running is treated as free again.
CREATE OR REPLACE FUNCTION public.claim_build_agent(_user uuid, _engine text, _request_key text, _project uuid)
RETURNS public.build_agents
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE a public.build_agents;
BEGIN
  UPDATE public.build_agents b SET state = 'ready', current_request_key = NULL, current_project_id = NULL
  WHERE b.user_id = _user AND b.engine = _engine AND b.state = 'working'
    AND b.claimed_at < now() - interval '2 minutes'
    AND NOT EXISTS (SELECT 1 FROM public.chat_jobs j WHERE j.user_id = _user AND j.request_key = b.current_request_key AND j.status IN ('queued','running'))
    AND NOT EXISTS (SELECT 1 FROM public.agent_queue q WHERE q.request_key = b.current_request_key AND q.status = 'dispatched' AND q.created_at > now() - interval '2 minutes');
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

-- Starts waiting work on free agents through the server build starter.
CREATE OR REPLACE FUNCTION public.dispatch_agent_queue(_user uuid)
RETURNS int
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'net'
AS $$
DECLARE q record; a public.build_agents; tok text; n int := 0; hdrs jsonb;
BEGIN
  SELECT token INTO tok FROM public.job_resume_config WHERE id = 'default';
  IF tok IS NULL THEN RETURN 0; END IF;
  FOR q IN SELECT * FROM public.agent_queue WHERE user_id = _user AND status = 'waiting' ORDER BY created_at FOR UPDATE SKIP LOCKED LOOP
    a := public.claim_build_agent(_user, q.engine, q.request_key, q.project_id);
    CONTINUE WHEN a.id IS NULL;
    UPDATE public.agent_queue SET status = 'dispatched', agent_id = a.id WHERE id = q.id;
    hdrs := jsonb_build_object(
      'Content-Type', 'application/json', 'x-project-id', q.project_id::text, 'x-forge-mode', 'build',
      'x-forge-engine', 'openrouter', 'x-forge-auto', 'on', 'x-forge-request-key', q.request_key,
      'x-forge-agent', a.id::text, 'x-forge-resume-user', _user::text, 'x-forge-resume-token', tok);
    IF q.engine <> 'openrouter' THEN hdrs := hdrs || jsonb_build_object('x-forge-build-provider', q.engine); END IF;
    PERFORM net.http_post(
      url := 'https://project--4cd30b31-2a37-4c66-9cee-ab3d574ad805.lovable.app/api/public/chat',
      headers := hdrs,
      body := jsonb_build_object('messages', jsonb_build_array(jsonb_build_object('id', gen_random_uuid()::text, 'role', 'user',
        'parts', jsonb_build_array(jsonb_build_object('type', 'text', 'text', q.prompt))))),
      timeout_milliseconds := 600000);
    n := n + 1;
  END LOOP;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.dispatch_agent_queue(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.dispatch_agent_queue(uuid) TO service_role;

-- When work ends, free its agent (or pause it on a rate limit / credit error, moving the work once
-- to another agent of the same engine), then start anything waiting.
CREATE OR REPLACE FUNCTION public.release_build_agent()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE a public.build_agents; limited boolean; q public.agent_queue;
BEGIN
  IF NEW.status IN ('queued','running') OR OLD.status NOT IN ('queued','running') THEN RETURN NEW; END IF;
  SELECT * INTO a FROM public.build_agents WHERE user_id = NEW.user_id AND current_request_key = NEW.request_key;
  IF a.id IS NULL THEN RETURN NEW; END IF;
  limited := NEW.status = 'failed' AND coalesce(NEW.error, '') ~* '(\m429\M|\m402\M|rate.?limit|too many requests|insufficient|credit|quota)';
  UPDATE public.build_agents SET state = CASE WHEN limited THEN 'paused' ELSE 'ready' END,
    paused_reason = CASE WHEN limited THEN left(NEW.error, 300) ELSE NULL END,
    current_request_key = NULL, current_project_id = NULL
  WHERE id = a.id;
  IF limited THEN
    SELECT * INTO q FROM public.agent_queue WHERE request_key = NEW.request_key;
    IF coalesce(q.attempt, 0) = 0 AND NEW.prompt IS NOT NULL THEN
      INSERT INTO public.agent_queue (user_id, project_id, engine, request_key, prompt, attempt)
      VALUES (NEW.user_id, NEW.project_id, a.engine, NEW.request_key || '-moved', NEW.prompt, 1)
      ON CONFLICT (request_key) DO NOTHING;
    END IF;
  END IF;
  PERFORM public.dispatch_agent_queue(NEW.user_id);
  RETURN NEW;
END $$;
CREATE TRIGGER chat_jobs_release_agent AFTER UPDATE OF status ON public.chat_jobs
FOR EACH ROW EXECUTE FUNCTION public.release_build_agent();

ALTER PUBLICATION supabase_realtime ADD TABLE public.build_agents;
ALTER PUBLICATION supabase_realtime ADD TABLE public.agent_queue;