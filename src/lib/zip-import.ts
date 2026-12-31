import { unzipSync } from "fflate";
import { importedFileContent, safeImportedPath, type ImportedProjectFile, type SkippedImportFile } from "./import-files";

/** True when the file is a zip — checks the name, the type, or the "PK" bytes at the start (phones often hide the name/type). */
export async function isZipFile(file: File): Promise<boolean> {
  if (/\.zip$/i.test(file.name) || /zip/i.test(file.type)) return true;
  try {
    const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());
    return head[0] === 0x50 && head[1] === 0x4b;
  } catch {
    return false;
  }
}

/**
 * Unpack every regular file. Known source/config formats stay editable text;
 * images, fonts, archives and unknown formats keep their exact bytes as data
 * URLs. Unsafe paths and unreadable entries are reported individually.
 */
export async function unpackZip(file: File): Promise<{ files: ImportedProjectFile[]; skipped: number; skippedFiles: SkippedImportFile[] }> {
  const entries = unzipSync(new Uint8Array(await file.arrayBuffer()));
  const rows = Object.entries(entries)
    .filter(([path]) => !path.endsWith("/"))
    .map(([path, data]) => ({ path, data }));

  // Strip only a shared archive wrapper, never a real source/public folder.
  let strip = "";
  while (rows.length && rows.every((row) => row.path.slice(strip.length).includes("/"))) {
    const first = rows[0];
    if (!first) break;
    const top = first.path.slice(strip.length).split("/")[0] ?? "";
    if (!top || !rows.every((row) => row.path.startsWith(`${strip}${top}/`))) break;
    if (/^(src|public|app|assets|components|pages|lib|static|node_modules|\.git)$/i.test(top)) break;
    strip += `${top}/`;
  }

  const files: ImportedProjectFile[] = [];
  const skippedFiles: SkippedImportFile[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    const path = row.path.slice(strip.length);
    if (!safeImportedPath(path)) {
      skippedFiles.push({ path: row.path, reason: "Unsafe file path" });
      continue;
    }
    if (seen.has(path)) {
      skippedFiles.push({ path, reason: "The ZIP contains this path more than once; the first copy was kept" });
      continue;
    }
    try {
      files.push({ path, content: importedFileContent(path, row.data) });
      seen.add(path);
    } catch (error) {
      skippedFiles.push({ path, reason: error instanceof Error ? error.message : "Could not read this file" });
    }
  }
  files.sort((a, b) => a.path.localeCompare(b.path));

  // Build runner: save the missing Vite/React setup once, under the hidden
  // .code-haven-build/scaffold/ folder. The user's own files are never replaced.
  const { scaffoldBuild } = await import("./zip-scaffold");
  const userFiles = files.filter((f) => !f.path.startsWith(".code-haven-build/"));
  for (const added of scaffoldBuild(userFiles).added) {
    const i = files.findIndex((f) => f.path === added.path);
    if (i >= 0) files[i] = added;
    else files.push(added);
  }
  return { files, skipped: skippedFiles.length, skippedFiles };
}
