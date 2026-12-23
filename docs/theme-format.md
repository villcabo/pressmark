# Theme pack format

A theme pack is a folder with two required files:

```
my-theme/
├─ theme.json      identity, tokens and page geometry
├─ theme.css       styles, which consume the tokens through var(--name)
├─ img/            optional: logos
└─ fonts/          optional: bundled typefaces
```

The formal schema lives in [`../themes/theme.schema.json`](../themes/theme.schema.json).
`bun run validate` checks the built-in packs against it, and
`node tools/validate.mjs <folder>` the ones in a folder of yours.

## The rule that holds everything together

> **The palette and the page geometry live in `theme.json`. The CSS only
> consumes them.**

The renderer reads `theme.json`, emits the tokens as CSS variables on `:root`,
and only then loads `theme.css`. That is why a `theme.css` **cannot** declare
`:root` or `@page` — the validator rejects it.

Why so strict? Because the alternative was already tried and it failed: in the
old format the margin lived in the CSS *and* in a separate JSON, with different
values in all six themes and nothing to warn anyone. One source of truth is not
purism here, it is the only thing that keeps that from happening again. See
[`format-rationale.md`](format-rationale.md).

## `theme.json`

```jsonc
{
  "$schema": "../theme.schema.json",
  "id": "my-theme",              // must match the folder name
  "name": "My Theme",
  "version": "1.0.0",
  "extends": "_base",            // key-by-key inheritance; CSS is stacked

  "tokens": {                    // emitted as --accent, --ink, ...
    "accent": "#1e4d3b",
    "cover-offset": "58mm"
  },

  "page": {
    "size": "A4",                // or { "width": "...", "height": "..." }
    "margin": { "top": "24mm", "right": "19mm", "bottom": "18mm", "left": "19mm" },
    "printBackground": true
  },

  "cover": { "enabled": true, "break": "page" },

  "footer": {
    "enabled": true,
    "left":  "{{vars.confidentiality}}",
    "right": "Page {{page}} of {{pages}}",
    "rule": true
  },
  "vars": { "confidentiality": "Confidential · internal use" }
}
```

### Inheritance

`extends` merges **key by key** (shallow): `tokens`, `page`, `cover`, `header`,
`footer`, `vars` and `assets`. `fonts` are added to the parent's. CSS is not merged, it is **stacked**: the parent's first,
then your own. `extends: null` inherits nothing.

A pack whose `id` starts with `_` is internal: you can inherit from it, but it
is not offered to the user as a choice.

### Localized text

Anything the reader sees can be a plain string or an object keyed by language:

```jsonc
"footer": { "right": { "en": "Page {{page}} of {{pages}}",
                       "es": "Página {{page}} de {{pages}}" } }
```

It applies to `name`, `description`, `vars`, header and footer slots, and the
labels in `tokenSchema` / `varSchema`. A plain string is used for every
language, so no pack is forced to translate anything.

The fallback chain, in order: exact match, the requested base language
(`pt-BR` falls back to `pt`), any variant of that language, `en`, any variant of
`en`, and finally the first key in alphabetical order. Alphabetical order is not
arbitrary — Go maps iterate randomly, and without a stable rule the CLI and the
plugin could pick different text for the same pack.

## Cover pages by convention

There is no special markup. The cover is built from what you already write:

```markdown
# Document title                <- the first h1: the title

**System:** X · **Date:** Y     <- the paragraph (or table) that follows: metadata

---                             <- the first <hr>: closes the cover
```

`cover.enabled` turns the treatment on; `cover.break` decides whether the `<hr>`
breaks the page. The height is controlled by the `cover-offset` token, not by
CSS.

Both a paragraph and a **table** work as the metadata block. Real documents tend
to use a two-column table, and it is styled as metadata rather than as a data
table: no header band, narrow first column in the muted color.

### Logo and full-bleed covers

```jsonc
"assets": { "white": "img/logo-white.svg", "color": "img/logo.svg" },
"cover":  { "enabled": true, "bleed": true, "logo": "white", "logoWidth": "60mm" },
"header": { "enabled": true, "logo": "color", "logoHeight": "8mm", "right": "{{title}}" }
```

`cover.logo` is drawn above the title and works on any cover.

`cover.bleed` paints the cover edge to edge, with no margin, header or footer on
it. The color is the `cover-bg` token, or `accent` if the pack does not declare
one. It applies only when the note really opens with a cover: an `h1`, then an
`---` before any other heading. The article then also carries the class
`pm-bleed`, so **style a colored cover under `.pm-bleed`**: white text set on
`.pm-doc > h1` would be invisible in a note without a cover.

In a pack with `bleed`, the header and footer are CSS margin boxes instead of
print templates, because templates are stamped on every page. They need Chrome
131 or later; an older one prints the document without them. `{{file}}` is empty
there.

## Images and fonts

```jsonc
"fonts": [
  { "family": "Brand Sans", "weight": 400, "files": ["fonts/brand-400.woff2"] },
  { "family": "Brand Sans", "weight": 700, "files": ["fonts/brand-700.woff2"] }
],
"tokens": { "font": "\"Brand Sans\", sans-serif" }
```

Paths are relative to the folder of the pack that declares them and cannot leave
it. Images can be `svg`, `png`, `jpg` or `webp`; fonts, `woff2`, `woff`, `ttf` or
`otf`. Files are inlined when printing: the pack stays a folder you can copy, and
nothing is downloaded. A missing file is an error, not a document without its
logo. Bundling the font is also what makes the same document break its lines in
the same places on every machine.

## Sharing a pack as a `.zip`

In the plugin, **Settings → Formats as .zip files** imports and exports packs.
The archive holds one pack, in a folder named after its `id`. The CLI reads the
same file without extracting it:

```bash
pressmark report.md --themes my-theme.zip --theme my-theme
```

## Header and footer

They are composed from `left` / `center` / `right` slots. The renderer generates
the HTML and **injects the side margin itself**, so it can never drift out of
sync with `page.margin`.

Placeholders: `{{page}}`, `{{pages}}`, `{{title}}`, `{{date}}`, `{{file}}`,
`{{vars.ANY}}`, and `{{fm.FIELD}}` for any field in the note's frontmatter. A
field the note does not have prints nothing.

`logo` names an entry in `assets` and takes the left slot, replacing its text.

## HTML structure contract

Both renderers wrap the document in:

```html
<article class="pm-doc"> ... </article>
```

and guarantee that top-level blocks (`h1`, `p`, `hr`, `table`, ...) are
**direct** children of that element. The theme CSS depends on it:
`.pm-doc > h1:first-of-type` is what builds the cover.

Without this contract the same theme pack would render differently in the
terminal and in Obsidian, which is exactly what this project exists to prevent.

## `tokenSchema`, `varSchema` and the settings UI

`themes/_base/theme.json` declares the type and label of every token:

```jsonc
"tokenSchema": {
  "accent": { "type": "color", "group": "palette", "label": "Accent" }
}
```

Types: `color`, `font-stack`, `length`, `number`, `text`.

**The plugin builds its form by reading this.** There are no hand-written color
pickers: you add a token together with its schema entry and its control shows
up on its own. A token with no schema entry is a validation error.

`varSchema` is the same thing for `vars` — the text a format prints, such as the
footer notice. A var declared there becomes editable from the settings tab.

The final precedence for a var, highest first:

```
the note's frontmatter  >  the user's override  >  the theme pack
```
