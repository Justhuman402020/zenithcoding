import { describe, expect, it } from "vitest";
import { readAllProjectFiles } from "@/lib/project-files";

function fakeFileClient(rows: Array<{ path: string; content: string }>) {
  return {
    from() {
      let from = 0;
      let to = 0;
      const query = {
        select: () => query,
        eq: () => query,
        order: () => query,
        or: () => query,
        range(start: number, end: number) {
          from = start;
          to = end;
          return Promise.resolve({ data: rows.slice(from, to + 1), error: null });
        },
      };
      return query;
    },
  };
}

describe("complete project file reads", () => {
  it("reads every page instead of truncating a large import", async () => {
    const expected = Array.from({ length: 1100 }, (_, index) => ({ path: `file-${String(index).padStart(4, "0")}.txt`, content: String(index) }));
    const rows = await readAllProjectFiles(fakeFileClient(expected), "project-1");
    expect(rows).toEqual(expected);
  });
});
