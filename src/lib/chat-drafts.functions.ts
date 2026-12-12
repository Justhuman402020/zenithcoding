import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const pid = z.object({ projectId: z.string().uuid() });
async function owns(ctx: any, projectId: string) {
  const { assertOwnsProject } = await import("./project-secrets.server");
  await assertOwnsProject(ctx.supabase, ctx.userId, projectId);
  return ctx.supabase as any;
}

/** The owner's handed-over draft for one project chat, if any. */
export const getDraft = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { projectId: string }) => pid.parse(d))
  .handler(async ({ data, context }) => {
    const db = await owns(context, data.projectId);
    const { data: r } = await db.from("chat_drafts").select("content,attachments,from_device,updated_at").eq("project_id", data.projectId).eq("user_id", (context as any).userId).maybeSingle();
    if (!r) return null;
    return { content: r.content as string, attachments: (r.attachments ?? []) as any[], fromDevice: r.from_device as string, updatedAt: String(r.updated_at) };
  });

export const saveDraft = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => pid.extend({ content: z.string().max(100_000), attachments: z.array(z.any()).max(10), device: z.string().max(80) }).parse(d))
  .handler(async ({ data, context }) => {
    const db = await owns(context, data.projectId);
    const { error } = await db.from("chat_drafts").upsert({ user_id: (context as any).userId, project_id: data.projectId, content: data.content, attachments: data.attachments, from_device: data.device, updated_at: new Date().toISOString() });
    if (error) throw new Error("Could not save the draft");
    return { ok: true };
  });

export const clearDraft = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { projectId: string }) => pid.parse(d))
  .handler(async ({ data, context }) => {
    const db = await owns(context, data.projectId);
    await db.from("chat_drafts").delete().eq("project_id", data.projectId).eq("user_id", (context as any).userId);
    return { ok: true };
  });
