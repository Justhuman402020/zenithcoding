ALTER TABLE public.build_agents DROP CONSTRAINT IF EXISTS build_agents_engine_check;
ALTER TABLE public.build_agents ADD CONSTRAINT build_agents_engine_check CHECK (engine IN ('openrouter','openai','claude','xai','perplexity','kimi'));

ALTER TABLE public.agent_queue DROP CONSTRAINT IF EXISTS agent_queue_engine_check;
ALTER TABLE public.agent_queue ADD CONSTRAINT agent_queue_engine_check CHECK (engine IN ('openrouter','openai','claude','xai','perplexity','kimi'));

ALTER TABLE public.agent_limits DROP CONSTRAINT IF EXISTS agent_limits_engine_check;
ALTER TABLE public.agent_limits ADD CONSTRAINT agent_limits_engine_check CHECK (engine IN ('openrouter','openai','claude','xai','perplexity','kimi'));