/**
 * Files bundled inside a theme pack: logos and fonts.
 *
 * They are inlined as data URIs so the document has no paths to break and
 * nothing to fetch while printing. The Go twin is cli/internal/theme/assets.go;
 * both run testdata/conformance/cases.json.
 */
import type { Font, ThemeFS } from "./theme";

const MIME: Record<string, string> = {
  svg: "image/svg+xml",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  woff2: "font/woff2",
  woff: "font/woff",
  ttf: "font/ttf",
  otf: "font/otf",
};

/**
 * Whether a path stays inside the pack that declares it. Packs get shared, so
 * one must not be able to pull a file from elsewhere in the vault into a PDF.
 */
export function isInsidePack(path: string): boolean {
  return (
    path !== "" &&
    !/[\\:]/.test(path) &&
    path.split("/").every((part) => part !== "" && part !== "." && part !== "..")
  );
}

export async function dataURI(fs: ThemeFS, id: string, file: string): Promise<string> {
  if (!isInsidePack(file)) throw new Error(`theme "${id}": invalid path "${file}"`);
  const mime = MIME[file.slice(file.lastIndexOf(".") + 1).toLowerCase()];
  if (!mime) throw new Error(`theme "${id}": unsupported file type "${file}"`);
  const bytes = (await fs.readBinary?.(`${id}/${file}`)) ?? null;
  if (bytes === null) throw new Error(`theme "${id}": could not find "${file}"`);
  return `data:${mime};base64,${base64(bytes)}`;
}

export async function fontFaceCSS(
  fs: ThemeFS,
  id: string,
  fonts: Font[] | undefined,
): Promise<string> {
  let css = "";
  for (const f of fonts ?? []) {
    const sources: string[] = [];
    for (const file of f.files) sources.push(`url("${await dataURI(fs, id, file)}")`);
    css +=
      `@font-face { font-family: "${f.family}"; font-weight: ${f.weight ?? "normal"}; ` +
      `font-style: ${f.style ?? "normal"}; src: ${sources.join(", ")}; }\n`;
  }
  return css;
}

function base64(bytes: Uint8Array): string {
  // In chunks: spreading a whole font into one call overflows the stack.
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}
