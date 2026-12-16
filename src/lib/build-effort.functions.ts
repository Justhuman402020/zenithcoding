import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { EFFORTS, normalizeEfforts } from "./build-effort";
import { isOwner } from "./owner-policy";
export const getBuildEfforts = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  const { data, error } = await context.supabase.from("user_settings").select("build_efforts").eq("user_id", context.userId).maybeSingle();
  if (error) throw new Error("Could not load effort settings");
  return normalizeEfforts(data?.build_efforts);
});
export const saveBuildEfforts = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ openrouter: z.enum(EFFORTS), openai: z.enum(EFFORTS), claude: z.literal("auto"), xai: z.literal("auto"), perplexity: z.literal("auto"), kimi: z.literal("auto") }).parse(input))
  .handler(async ({ data, context }) => {
    const { data: auth } = await context.supabase.auth.getUser();
    if (!isOwner(auth.user)) throw new Error("Not available");
    const { error } = await context.supabase.from("user_settings").upsert({ user_id: context.userId, build_efforts: data, updated_at: new Date().toISOString() });
    if (error) throw new Error("Could not save effort settings");
    return data;
  });
