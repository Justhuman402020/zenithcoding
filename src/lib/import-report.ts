import type { SkippedImportFile } from "./import-files";

export type ImportReport = {
  source: "GitHub" | "ZIP";
  skipped: SkippedImportFile[];
};

function storageKey(projectId: string) {
  return `codehaven:import-report:${projectId}`;
}

export function saveImportReport(projectId: string, report: ImportReport) {
  try {
    if (report.skipped.length) sessionStorage.setItem(storageKey(projectId), JSON.stringify(report));
    else sessionStorage.removeItem(storageKey(projectId));
  } catch {
    // Private browsing can disable session storage; the import still proceeds.
  }
}

export function readImportReport(projectId: string): ImportReport | null {
  try {
    const raw = sessionStorage.getItem(storageKey(projectId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ImportReport;
    if ((parsed.source !== "GitHub" && parsed.source !== "ZIP") || !Array.isArray(parsed.skipped)) return null;
    return {
      source: parsed.source,
      skipped: parsed.skipped.filter((item) => item && typeof item.path === "string" && typeof item.reason === "string"),
    };
  } catch {
    return null;
  }
}

export function importReportText(report: ImportReport): string {
  return report.skipped.map((item) => `${item.path}: ${item.reason}`).join("\n");
}
