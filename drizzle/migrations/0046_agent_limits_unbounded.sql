ALTER TABLE public.agent_limits DROP CONSTRAINT IF EXISTS agent_limits_max_working_check;
ALTER TABLE public.agent_limits ADD CONSTRAINT agent_limits_max_working_check CHECK (max_working >= 1);