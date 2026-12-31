DROP POLICY "Owners read their telemetry" ON public.agent_telemetry_events;
CREATE POLICY "Owners read their telemetry" ON public.agent_telemetry_events FOR SELECT TO authenticated USING ((select auth.uid()) = user_id);
DROP POLICY "Owners read their intel settings" ON public.agent_intel_settings;
CREATE POLICY "Owners read their intel settings" ON public.agent_intel_settings FOR SELECT TO authenticated USING ((select auth.uid()) = user_id);
DROP POLICY "Owners insert their intel settings" ON public.agent_intel_settings;
CREATE POLICY "Owners insert their intel settings" ON public.agent_intel_settings FOR INSERT TO authenticated WITH CHECK ((select auth.uid()) = user_id);
DROP POLICY "Owners update their intel settings" ON public.agent_intel_settings;
CREATE POLICY "Owners update their intel settings" ON public.agent_intel_settings FOR UPDATE TO authenticated USING ((select auth.uid()) = user_id) WITH CHECK ((select auth.uid()) = user_id);