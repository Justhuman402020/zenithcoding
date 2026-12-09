export type ProjectFileRecord = { path: string; content?: string | null };
type FileTableClient = { from: (table: string) => any };

const PAGE_SIZE = 500;

/** Read one project in deterministic pages; hosted APIs commonly cap a response at 1,000 rows. */
export async function readAllProjectFiles<T extends ProjectFileRecord>(
  supabase: FileTableClient,
  projectId: string,
  select = "path,content",
  sourceOnly = false,
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    let query = supabase.from("files").select(select).eq("project_id", projectId).order("path");
    if (sourceOnly) query = query.or("kind.is.null,kind.neq.build");
    const { data, error } = await query.range(from, from + PAGE_SIZE - 1);
    if (error) throw new Error(error.message);
    const page = (data ?? []) as T[];
    rows.push(...page);
    if (page.length < PAGE_SIZE) return rows;
  }
}
