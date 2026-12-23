/**
 * Theme packs as a single .zip file.
 *
 * A .zip comes from someone else, so everything here treats it as untrusted:
 * names, sizes and file types are checked before anything is written.
 */
import { unzipSync, zipSync } from "fflate";
import { isInsidePack } from "./assets";
import type { Theme, ThemeFS } from "./theme";

/** Files of one pack, keyed by their path inside its folder. */
export type PackFiles = Record<string, Uint8Array>;

const ALLOWED = /\.(json|css|svg|png|jpe?g|webp|woff2?|ttf|otf|md|txt)$/i;
const MAX_FILES = 100;
const MAX_BYTES = 20 * 1024 * 1024;

/**
 * The files go under a folder named after the pack: that is the layout the
 * CLI's --themes expects, so the same .zip works there unextracted.
 */
export function zipPack(id: string, files: PackFiles): Uint8Array {
  const entries = Object.entries(files).map(([name, bytes]) => [`${id}/${name}`, bytes] as const);
  return zipSync(Object.fromEntries(entries));
}

/**
 * Reads a pack from a .zip, with its files at the root or inside one folder.
 *
 * @throws when the archive is damaged, too large, or not exactly one pack.
 */
export function unzipPack(zip: Uint8Array): { id: string; files: PackFiles } {
  let count = 0;
  let bytes = 0;
  const entries = unzipSync(zip, {
    filter: ({ name, originalSize }) => {
      if (name.endsWith("/") || name.startsWith("__MACOSX/") || name.endsWith(".DS_Store")) {
        return false;
      }
      if (!isInsidePack(name)) throw new Error(`invalid path "${name}"`);
      if (!ALLOWED.test(name)) throw new Error(`unsupported file type "${name}"`);
      count++;
      bytes += originalSize;
      if (count > MAX_FILES || bytes > MAX_BYTES) throw new Error("the file is too large");
      return true;
    },
  });

  const manifests = Object.keys(entries).filter((n) => /^([^/]+\/)?theme\.json$/.test(n));
  if (manifests.length !== 1) throw new Error("the file must hold exactly one theme.json");
  const root = manifests[0]!.slice(0, -"theme.json".length);

  const files: PackFiles = {};
  for (const [name, content] of Object.entries(entries)) {
    if (!name.startsWith(root)) throw new Error(`"${name}" is outside the pack folder`);
    files[name.slice(root.length)] = content;
  }

  const { id } = JSON.parse(new TextDecoder().decode(files["theme.json"])) as Partial<Theme>;
  if (typeof id !== "string" || !/^[a-z0-9][a-z0-9-]*$/.test(id)) {
    throw new Error("theme.json has no valid id");
  }
  return { id, files };
}

/** Lets a pack be resolved from memory, to check it before writing it. */
export function packFS(id: string, files: PackFiles): ThemeFS {
  const find = (path: string) =>
    path.startsWith(`${id}/`) ? (files[path.slice(id.length + 1)] ?? null) : null;
  return {
    read: async (path) => {
      const bytes = find(path);
      return bytes && new TextDecoder().decode(bytes);
    },
    readBinary: async (path) => find(path),
  };
}
