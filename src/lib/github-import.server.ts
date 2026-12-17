import { importedFileContent, safeImportedPath, type ImportedProjectFile, type SkippedImportFile } from "./import-files";

export type RepoTreeBlob = { path: string; sha: string; size: number };
export type GithubBlobBatchResult = { files: ImportedProjectFile[]; failed: SkippedImportFile[] };

export const MAX_REPO_FILES = 5000;
export const MAX_REPO_FILE_BYTES = 25 * 1024 * 1024;
export const MAX_REPO_TOTAL_BYTES = 250 * 1024 * 1024;

export function cleanGithubPathPart(value: string) {
  return encodeURIComponent(value.trim()).replace(/%2F/g, "/");
}

export function normalizeGithubProjectName(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "");
}

export function isCloseGithubProjectName(a: string, b: string) {
  const left = normalizeGithubProjectName(a);
  const right = normalizeGithubProjectName(b);
  if (!left || !right) return false;
  if (left === right || left.includes(right) || right.includes(left)) return true;

  const maxDistance = Math.max(left.length, right.length) <= 14 ? 2 : 3;
  let previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let i = 1; i <= left.length; i += 1) {
    const current = [i];
    let rowMin = current[0];
    for (let j = 1; j <= right.length; j += 1) {
      const cost = left[i - 1] === right[j - 1] ? 0 : 1;
      const next = Math.min(
        (current[j - 1] ?? 0) + 1,
        (previous[j] ?? 0) + 1,
        (previous[j - 1] ?? 0) + cost,
      );
      current[j] = next;
      rowMin = Math.min(rowMin ?? next, next);
    }
    if ((rowMin ?? 0) > maxDistance) return false;
    previous = current;
  }
  return (previous[right.length] ?? maxDistance + 1) <= maxDistance;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Fetch with backoff on 403/429 (secondary rate limits), honoring Retry-After,
// then one unauthenticated retry (public repos need no token).
export async function ghFetch(url: string, headers: Record<string, string>, tries = 4): Promise<Response> {
  const requestHeaders = new Headers(headers);
  requestHeaders.set("User-Agent", "CodeHaven/1.0");
  let res: Response | null = null;
  for (let a = 0; a < tries; a += 1) {
    res = await fetch(url, { headers: requestHeaders }).catch(() => null);
    if (res && res.status !== 403 && res.status !== 429) return res;
    const ra = Number(res?.headers.get("retry-after"));
    const wait = Number.isFinite(ra) && ra > 0 ? Math.min(ra, 20) * 1000 : Math.min(800 * 2 ** a, 8000);
    await sleep(wait + Math.random() * 300);
  }
  if (requestHeaders.has("Authorization")) {
    requestHeaders.delete("Authorization");
    const r2 = await fetch(url, { headers: requestHeaders }).catch(() => null);
    if (r2) return r2;
  }
  if (!res) throw new Error("GitHub could not be reached");
  return res;
}

// Use an anonymous retry when GitHub rejects a token, without deleting it.
export async function verifiedGithubToken(owner: string, repo: string, token?: string) {
  if (!token) return undefined;
  try {
    const r = await fetch(`https://api.github.com/repos/${cleanGithubPathPart(owner)}/${cleanGithubPathPart(repo)}`, {
      headers: { Accept: "application/vnd.github+json", Authorization: `Bearer ${token}`, "User-Agent": "CodeHaven/1.0" },
    });
    if (r.status === 401 || r.status === 403) return undefined;
  } catch {}
  return token;
}

export function friendlyGithubError(status: number, fallback: string) {
  if (status === 403 || status === 429)
    return "GitHub blocked the copy. Wait a minute and try again, or check the saved GitHub token in Admin → Integrations.";
  return fallback;
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function stripPath(path: string, stripPrefix: string) {
  if (!stripPrefix) return path;
  return path.replace(new RegExp(`^${escapeRegExp(stripPrefix)}/?`), "");
}

/** Read every blob with independent retries and return named failures. */
export async function readGithubBlobBatch({
  owner,
  repo,
  blobs,
  token,
  stripPrefix,
}: {
  owner: string;
  repo: string;
  blobs: { path: string; sha: string }[];
  token?: string;
  stripPrefix?: string;
}): Promise<GithubBlobBatchResult> {
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "CodeHaven/1.0",
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  const strip = stripPrefix || "";
  const files: ImportedProjectFile[] = [];
  const failed: SkippedImportFile[] = [];
  let idx = 0;

  async function worker() {
    while (idx < blobs.length) {
      const i = idx++;
      const b = blobs[i];
      if (!b) continue;
      const path = stripPath(b.path, strip);
      let lastReason = "GitHub did not return this file";
      let copied = false;
      let attempts = 0;
      for (let attempt = 1; attempt <= 3 && !copied; attempt += 1) {
        attempts = attempt;
        try {
          await sleep(40 + Math.random() * 120);
          const r = await ghFetch(
            `https://api.github.com/repos/${cleanGithubPathPart(owner)}/${cleanGithubPathPart(repo)}/git/blobs/${b.sha}`,
            headers,
            2,
          );
          if (!r.ok) {
            lastReason = `GitHub returned ${r.status} after this attempt`;
            continue;
          }
          const j = await r.json();
          const bytes = j.encoding === "base64"
            ? new Uint8Array(Buffer.from(String(j.content ?? ""), "base64"))
            : new TextEncoder().encode(String(j.content ?? ""));
          if (bytes.length > MAX_REPO_FILE_BYTES) {
            lastReason = `File is larger than ${MAX_REPO_FILE_BYTES / 1024 / 1024} MB`;
            break;
          }
          if (path) {
            files.push({ path, content: importedFileContent(path, bytes) });
            copied = true;
          } else {
            lastReason = "The file path is outside the selected folder";
            break;
          }
        } catch (error) {
          lastReason = error instanceof Error ? error.message : "The file download failed";
        }
      }
      if (!copied) failed.push({ path: path || b.path, reason: `${lastReason} (${attempts} download attempt${attempts === 1 ? "" : "s"})` });
    }
  }
  await Promise.all(Array.from({ length: 3 }, worker));
  files.sort((a, b) => a.path.localeCompare(b.path));
  failed.sort((a, b) => a.path.localeCompare(b.path));
  return { files, failed };
}

/** Full-repository path used by direct imports and mirroring. */
export async function readGithubRepoFiles({
  owner,
  repo,
  branch,
  subpath,
  token,
}: {
  owner: string;
  repo: string;
  branch?: string;
  subpath?: string;
  token?: string;
}) {
  const tree = await readGithubRepoTree({ owner, repo, branch, subpath, token });
  const files: ImportedProjectFile[] = [];
  const skippedFiles = [...tree.skippedFiles];
  for (let i = 0; i < tree.blobs.length; i += 30) {
    const batch = await readGithubBlobBatch({
      owner,
      repo,
      blobs: tree.blobs.slice(i, i + 30),
      token,
      stripPrefix: tree.stripPrefix,
    });
    files.push(...batch.files);
    skippedFiles.push(...batch.failed);
  }
  files.sort((a, b) => a.path.localeCompare(b.path));
  return { branch: tree.branch, files, skippedFiles };
}

// Fast: fetch only the git tree — no blob contents. The browser then requests
// small batches so one server invocation never holds the whole repository.
export async function readGithubRepoTree({
  owner,
  repo,
  branch,
  subpath,
  token,
}: {
  owner: string;
  repo: string;
  branch?: string;
  subpath?: string;
  token?: string;
}): Promise<{ branch: string; blobs: RepoTreeBlob[]; stripPrefix: string; skippedFiles: SkippedImportFile[] }> {
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "CodeHaven/1.0",
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  owner = owner.trim();
  repo = repo.trim().replace(/\.git$/i, "");
  subpath = (subpath || "").replace(/^\/+|\/+$/g, "");
  if (!owner || !repo || owner.includes("..") || repo.includes("..") || owner.includes("/") || repo.includes("/")) {
    throw new Error("Invalid GitHub repository");
  }

  let resolvedBranch = branch?.trim();
  if (!resolvedBranch) {
    const mr = await ghFetch(`https://api.github.com/repos/${cleanGithubPathPart(owner)}/${cleanGithubPathPart(repo)}`, headers);
    if (!mr.ok) {
      if (mr.status === 404) {
        if (token) throw new Error(`Repo ${owner}/${repo} not found or not visible to your GitHub account.`);
        throw new Error(`Repo ${owner}/${repo} not found or is private. Connect GitHub first.`);
      }
      const body = await mr.text().catch(() => "");
      throw new Error(friendlyGithubError(mr.status, `Could not read repo: ${body.slice(0, 160) || mr.statusText}`));
    }
    resolvedBranch = (await mr.json()).default_branch || "main";
  }

  const treeBranch = resolvedBranch || "main";
  const treeUrl = `https://api.github.com/repos/${cleanGithubPathPart(owner)}/${cleanGithubPathPart(repo)}/git/trees/${cleanGithubPathPart(treeBranch)}?recursive=1`;
  const tr = await ghFetch(treeUrl, headers);
  if (!tr.ok) {
    const body = await tr.text().catch(() => "");
    throw new Error(friendlyGithubError(tr.status, `Could not read the repo files: ${body.slice(0, 180) || tr.statusText}`));
  }
  const tree = await tr.json();
  if (!Array.isArray(tree.tree)) throw new Error("Empty repo");
  if (tree.truncated) {
    throw new Error("GitHub could not return the complete file list for this repository. Import a subfolder so no files are missed.");
  }

  const stripPrefix = subpath || "";
  const blobs: RepoTreeBlob[] = [];
  const skippedFiles: SkippedImportFile[] = [];
  let totalBytes = 0;
  for (const node of tree.tree as Array<{ type?: string; path?: string; sha?: string; size?: number }>) {
    if (node.type !== "blob" || !node.path || !node.sha) continue;
    if (stripPrefix && node.path !== stripPrefix && !node.path.startsWith(`${stripPrefix}/`)) continue;
    const path = stripPath(node.path, stripPrefix);
    const size = Math.max(0, Number(node.size) || 0);
    if (!safeImportedPath(path)) {
      skippedFiles.push({ path, reason: "Unsafe file path" });
      continue;
    }
    if (size > MAX_REPO_FILE_BYTES) {
      skippedFiles.push({ path, reason: `Larger than the ${MAX_REPO_FILE_BYTES / 1024 / 1024} MB per-file limit` });
      continue;
    }
    if (blobs.length >= MAX_REPO_FILES) {
      skippedFiles.push({ path, reason: `Beyond the ${MAX_REPO_FILES.toLocaleString()}-file import limit` });
      continue;
    }
    if (totalBytes + size > MAX_REPO_TOTAL_BYTES) {
      skippedFiles.push({ path, reason: `Beyond the ${MAX_REPO_TOTAL_BYTES / 1024 / 1024} MB total import limit` });
      continue;
    }
    blobs.push({ path: node.path, sha: node.sha, size });
    totalBytes += size;
  }

  return { branch: treeBranch, blobs, stripPrefix, skippedFiles };
}
