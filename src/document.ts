/**
 * Document logic that does NOT depend on Obsidian.
 *
 * Lives apart from render.ts on purpose: this is what has to match the Go
 * side, and separating it makes it testable without the app. render.ts is
 * left with only what Obsidian's renderer needs.
 */
import type { Resolved, Band, Localized } from "./theme";
import { resolve } from "./locale";

/** Themes rely on `.pm-doc > h1:first-of-type` to build the cover page. */
export const WRAPPER = "pm-doc";

/** Emits the design tokens as CSS variables. Sorted: stable output. */
export function tokensCSS(tokens: Record<string, string> | undefined): string {
  if (!tokens || Object.keys(tokens).length === 0) return "";
  const rows = Object.keys(tokens)
    .sort()
    .map((k) => `  --${k}: ${tokens[k]};`)
    .join("\n");
  return `:root {\n${rows}\n}\n`;
}

export function coverCSS(t: Resolved): string {
  if (!t.cover?.enabled) return "";
  if (t.cover.break === "none") return "";
  return `.${WRAPPER} > hr:first-of-type { page-break-after: always; border: none; margin: 0; height: 0; }\n`;
}

/** Marks the document whose cover is painted edge to edge. */
export const BLEED = "pm-bleed";

/**
 * Whether the body opens with a cover: an h1, then an <hr> with no other
 * heading in between. Without that <hr> there is no telling where the cover
 * ends, and a full-bleed page would swallow the first section.
 */
export function opensWithCover(body: string): boolean {
  const open = /^\s*<h1[\s>]/i.exec(body);
  if (!open) return false;
  const rest = body.slice(open[0].length);
  const hr = rest.search(/<hr[\s/>]/i);
  return hr >= 0 && !/<h[1-6][\s>]/i.test(rest.slice(0, hr));
}

const MARGIN_BOXES = ["top-left", "top-center", "top-right", "bottom-left", "bottom-center", "bottom-right"];

/**
 * A full-bleed cover is a named page with no margin. Everything up to the
 * first <hr> belongs to it, and leaving that page is what breaks to the next.
 *
 * The widths are forced because content wider than the page makes Chrome
 * shrink the whole document to fit it.
 */
export function bleedCSS(t: Resolved): string {
  const left = t.page?.margin?.left ?? "0mm";
  const right = t.page?.margin?.right ?? "0mm";
  const block = `.${BLEED} > :not(hr ~ *)`;
  return (
    `@page pm-cover { margin: 0; background: var(--cover-bg, var(--accent)); ` +
    MARGIN_BOXES.map((b) => `@${b} { content: none; }`).join(" ") +
    ` }\n` +
    `${block} { page: pm-cover; margin-left: ${left} !important; margin-right: ${right} !important; }\n` +
    `.${BLEED} > table:not(hr ~ *) { width: calc(100% - ${left} - ${right}) !important; }\n` +
    `.${BLEED} > hr:first-of-type { page-break-after: auto !important; border: none; margin: 0; height: 0; }\n`
  );
}

function coverLogo(t: Resolved): string {
  const src = assetURI(t, t.cover?.logo);
  if (!src) return "";
  return `<img class="pm-cover-logo" alt="" src="${src}" style="display:block;width:${t.cover?.logoWidth ?? "50mm"}">\n`;
}

function assetURI(t: Resolved, name: string | undefined): string {
  if (!name) return "";
  const uri = t.assets?.[name];
  if (!uri) throw new Error(`theme "${t.id}": logo "${name}" is not declared in assets`);
  return uri;
}

export interface DocumentInput {
  title: string;
  body: string;
  theme: Resolved;
  /** BCP-47 tag. Drives hyphenation and quotes, and picks the localized text. */
  lang: string;
  vars?: Record<string, string>;
}

export function documentHTML({ title, body, theme: t, lang, vars }: DocumentInput): string {
  const cover = Boolean(t.cover?.enabled) && opensWithCover(body);
  const bleed = cover && Boolean(t.cover?.bleed);
  return `<!doctype html>
<html lang="${escape(lang)}">
<head>
<meta charset="utf-8">
<title>${escape(title)}</title>
<style>
html, body { margin: 0; padding: 0; }

/* Safety net against Obsidian's interface chrome. The renderer returns the
   DOM exactly as seen in the app; stripUI() removes what's known and this
   catches whatever shows up later under another class. */
button,
.copy-code-button,
.edit-block-button,
.collapse-indicator,
.heading-collapse-indicator,
.callout-fold,
.metadata-container,
.frontmatter,
.frontmatter-container { display: none !important; }
</style>
<style>
${tokensCSS(t.tokens)}</style>
<style>
${t.fontCSS ?? ""}</style>
<style>
${t.css}
${coverCSS(t)}${usesMarginBoxes(t) ? marginBoxCSS(t, vars, title, lang) : ""}${bleed ? bleedCSS(t) : ""}</style>
</head>
<body>
<article class="${WRAPPER}${bleed ? ` ${BLEED}` : ""}">
${cover ? coverLogo(t) : ""}${body}
</article>
</body>
</html>
`;
}

/**
 * Whether the bands are CSS margin boxes instead of printToPDF templates.
 *
 * Templates are stamped on every page, a full-bleed cover included; margin
 * boxes can be switched off for one named page. It depends on the theme and
 * not on the note, so a pack's bands look the same with and without a cover.
 */
export function usesMarginBoxes(t: Resolved): boolean {
  return Boolean(t.cover?.bleed);
}

export function marginBoxCSS(
  t: Resolved,
  vars: Record<string, string> | undefined,
  title: string,
  locale: string,
): string {
  const out: string[] = [];
  for (const [edge, b] of [["top", t.header], ["bottom", t.footer]] as const) {
    if (!b?.enabled) continue;
    const logo = assetURI(t, b.logo);
    const line = b.rule ? "0.5pt solid var(--rule, #e4e7ea)" : "none";
    const place =
      edge === "top"
        ? `vertical-align: bottom; margin-bottom: 5mm; padding-bottom: 2mm; border-bottom: ${line};`
        : `vertical-align: top; margin-top: 4mm; padding-top: 2mm; border-top: ${line};`;
    const common =
      `font-family: var(--font, sans-serif); font-size: ${b.fontSize ?? "7pt"}; ` +
      `color: ${b.color ?? "#8a9099"}; ${place}`;

    for (const side of ["left", "center", "right"] as const) {
      const image = side === "left" ? logo : "";
      const slot = image ? undefined : b[side];
      // An empty center would push the other two into equal thirds. The outer
      // boxes are always there so the rule spans the whole width.
      if (side === "center" && !slot) continue;
      const content = slot ? cssContent(slotParts(resolve(slot, locale), vars, title)) : '""';
      const picture = image
        ? ` width: 40%; background: url("${image}") no-repeat left bottom / auto ${b.logoHeight ?? "8mm"}; background-origin: content-box;`
        : "";
      out.push(`@${edge}-${side} { content: ${content}; text-align: ${side}; ${common}${picture} }`);
    }
  }
  return out.length ? `@page {\n${out.join("\n")}\n}\n` : "";
}

/**
 * Header or footer band for printToPDF.
 *
 * Chrome renders these in a SEPARATE context: they don't see the page's CSS
 * and don't inherit font size. Everything goes inline, and the side margin is
 * injected from page.margin — writing it by hand was what left the footer
 * 1mm off from the body in the old format.
 */
export function bandHTML(
  t: Resolved,
  b: Band | undefined,
  vars: Record<string, string> | undefined,
  title: string,
  locale: string,
): string {
  if (!b?.enabled) return "<span></span>";

  const left = t.page?.margin?.left ?? "0";
  const right = t.page?.margin?.right ?? "0";
  const size = b.fontSize ?? "7pt";
  const color = b.color ?? "#8a9099";
  const rule = b.rule ? "border-top:0.5pt solid #e4e7ea;padding-top:2mm;" : "";
  const logo = assetURI(t, b.logo);

  const slots = [b.left, b.center, b.right]
    .map((s, i) => {
      if (i === 0 && logo) {
        return `<span><img src="${logo}" style="height:${b.logoHeight ?? "8mm"}"></span>`;
      }
      return `<span>${s ? templateContent(slotParts(resolve(s, locale), vars, title)) : ""}</span>`;
    })
    .join("");

  return (
    `<div style="width:100%;box-sizing:border-box;` +
    `font-family:'Inter','Segoe UI',sans-serif;font-size:${size};color:${color};` +
    `padding:0 ${right} 0 ${left};display:flex;justify-content:space-between;` +
    `align-items:center;${rule}">${slots}</div>`
  );
}

type Part = { text: string } | { field: "page" | "pages" | "date" | "file" };

/** Splits a slot into literal text and the fields only the printer can fill. */
function slotParts(
  s: string,
  vars: Record<string, string> | undefined,
  title: string,
): Part[] {
  const parts: Part[] = [];
  let last = 0;
  for (const m of s.matchAll(/\{\{([^{}]+)\}\}/g)) {
    parts.push({ text: s.slice(last, m.index) });
    last = m.index + m[0].length;
    const key = m[1]!.trim();
    if (key === "page" || key === "pages" || key === "date" || key === "file") {
      parts.push({ field: key });
    } else if (key === "title") {
      parts.push({ text: title });
    } else if (key.startsWith("fm.")) {
      // A note without the field prints nothing: the placeholder is the
      // format's business, not something the reader should see.
      parts.push({ text: vars?.[key] ?? "" });
    } else {
      parts.push({ text: (key.startsWith("vars.") ? vars?.[key.slice(5)] : undefined) ?? m[0] });
    }
  }
  parts.push({ text: s.slice(last) });
  return parts.filter((p) => !("text" in p) || p.text !== "");
}

function templateContent(parts: Part[]): string {
  const classes = { page: "pageNumber", pages: "totalPages", date: "date", file: "url" };
  return parts
    .map((p) => ("text" in p ? escape(p.text) : `<span class="${classes[p.field]}"></span>`))
    .join("");
}

function cssContent(parts: Part[]): string {
  const values = parts.map((p) => {
    if ("text" in p) return cssString(p.text);
    if (p.field === "page") return "counter(page)";
    if (p.field === "pages") return "counter(pages)";
    // CSS has no counterpart for the file's address, only for the counters.
    // The "sv" locale formats a local date as YYYY-MM-DD.
    return p.field === "date" ? cssString(new Date().toLocaleDateString("sv")) : '""';
  });
  return values.length ? values.join(" ") : '""';
}

/** `<` is escaped too: the string sits inside a <style> element. */
function cssString(s: string): string {
  const escaped = s.replace(/[\\"<\n\r]/g, (c) => `\\${c.charCodeAt(0).toString(16)} `);
  return `"${escaped}"`;
}

function escape(s: string): string {
  return s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/**
 * Splits the YAML frontmatter from the body. TWIN of render.SplitFrontmatter in Go.
 *
 * Obsidian already filters it out on its own, but this does it anyway,
 * explicitly: that way the behavior is the SAME in the CLI and in the plugin,
 * and doesn't depend on an internal Obsidian detail that could change. It's
 * also needed to expose the fields as {{fm.field}}.
 *
 * Without this, the frontmatter's opening `---` is the document's first <hr>
 * and triggers the cover-page break right there: a blank page comes out.
 */
export function splitFrontmatter(src: string): {
  fields: Record<string, string> | null;
  body: string;
} {
  const lines = src.split("\n");
  if (lines.length < 2 || (lines[0] ?? "").trimEnd() !== "---") {
    return { fields: null, body: src };
  }
  let end = -1;
  for (let i = 1; i < lines.length; i++) {
    const l = (lines[i] ?? "").trimEnd();
    if (l === "---" || l === "...") {
      end = i;
      break;
    }
  }
  // No closing marker means it's NOT frontmatter: inventing one would eat content.
  if (end < 0) return { fields: null, body: src };

  const fields: Record<string, string> = {};
  for (const l of lines.slice(1, end)) {
    if (!l || l.trimStart().startsWith("#")) continue;
    if (l[0] === " " || l[0] === "\t" || l.trimStart().startsWith("- ")) continue;
    const i = l.indexOf(":");
    if (i < 0) continue;
    const k = l.slice(0, i).trim();
    let v = l.slice(i + 1).trim().replace(/^["']|["']$/g, "");
    if (v.startsWith("[") && v.endsWith("]")) v = v.slice(1, -1).trim();
    if (k) fields[k] = v;
  }
  return {
    fields: Object.keys(fields).length ? fields : null,
    body: lines.slice(end + 1).join("\n"),
  };
}

/** Joins the theme's vars with the frontmatter, accessible as {{fm.field}}. */
export function mergeVars(
  vars: Record<string, Localized> | undefined,
  fm: Record<string, string> | null,
  locale: string,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(vars ?? {})) out[k] = resolve(v, locale);
  for (const [k, v] of Object.entries(fm ?? {})) out[`fm.${k}`] = v;
  return out;
}

/** Title: frontmatter field, if not the first h1, if not the file name. */
export function titleFor(
  fields: Record<string, string> | null,
  body: string,
  fallback: string,
): string {
  const t = fields?.["title"];
  if (t) return t;
  return titleFrom(body, fallback);
}

/** Title from the first h1, for {{title}} and for the document's <title>. */
export function titleFrom(markdown: string, fallback: string): string {
  for (const l of markdown.split("\n")) {
    const t = l.trim();
    if (t.startsWith("# ")) return t.slice(2).trim();
  }
  return fallback;
}
