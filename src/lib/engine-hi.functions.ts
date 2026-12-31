import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { isOwner } from "./owner-policy";

export const testEngineHi = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ engine: z.enum(["openrouter", "claude", "openai", "xai", "perplexity", "kimi"]), provider: z.string().optional(), model: z.string().optional() }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: u } = await (context as any).supabase.auth.getUser();
    if (!u.user || !isOwner(u.user)) throw new Error("Not available");
    const { sayHi } = await import("./engine-hi.server");
    return sayHi(data.engine, data.model ? { ...(data.provider ? { provider: data.provider } : {}), model: data.model } : undefined);
  });
