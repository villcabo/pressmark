import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { bandHTML, documentHTML } from "./document";
import type { Resolved } from "./theme";

interface Case {
  name: string;
  why: string;
  title: string;
  theme: Resolved;
  body: string;
  contains?: string[];
  lacks?: string[];
  header?: string;
  footer?: string;
  expectError?: string;
}

const fixture = JSON.parse(
  readFileSync(new URL("../testdata/conformance/document.json", import.meta.url), "utf8"),
) as { lang: string; vars: Record<string, string>; cases: Case[] };

describe("document and bands (fixture shared with Go)", () => {
  test("there are cases to run", () => {
    expect(fixture.cases.length).toBeGreaterThan(0);
  });

  for (const c of fixture.cases) {
    test(c.name, () => {
      const { lang, vars } = fixture;
      const theme: Resolved = { ...c.theme, css: "", fontCSS: "", chain: [] };
      const build = () => documentHTML({ title: c.title, body: c.body, theme, lang, vars });

      if (c.expectError) {
        expect(build, c.why).toThrow(c.expectError);
        return;
      }
      const html = build();
      for (const s of c.contains ?? []) expect(html, c.why).toContain(s);
      for (const s of c.lacks ?? []) expect(html, c.why).not.toContain(s);
      for (const band of ["header", "footer"] as const) {
        if (c[band] === undefined) continue;
        expect(bandHTML(theme, theme[band], vars, c.title, lang), c.why).toBe(c[band]);
      }
    });
  }
});
