DROP POLICY "own limits read" ON public.agent_limits;
DROP POLICY "own limits insert" ON public.agent_limits;
DROP POLICY "own limits update" ON public.agent_limits;
DROP POLICY "own limits delete" ON public.agent_limits;
CREATE POLICY "own limits read" ON public.agent_limits FOR SELECT TO authenticated USING (user_id = (select auth.uid()));
CREATE POLICY "own limits insert" ON public.agent_limits FOR INSERT TO authenticated WITH CHECK (user_id = (select auth.uid()));
CREATE POLICY "own limits update" ON public.agent_limits FOR UPDATE TO authenticated USING (user_id = (select auth.uid())) WITH CHECK (user_id = (select auth.uid()));
CREATE POLICY "own limits delete" ON public.agent_limits FOR DELETE TO authenticated USING (user_id = (select auth.uid()));