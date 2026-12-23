import { describe, expect, test } from "bun:test";
import { zipSync } from "fflate";
import { load } from "./theme";
import { packFS, unzipPack, zipPack } from "./zip";

const text = (s: string) => new TextEncoder().encode(s);
const manifest = (extra = {}) =>
  text(JSON.stringify({ id: "brand", name: "Brand", version: "1.0.0", extends: null, ...extra }));

describe("theme packs as .zip", () => {
  test("a pack survives the round trip, images included", async () => {
    const files = {
      "theme.json": manifest({ assets: { logo: "img/logo.png" } }),
      "theme.css": text("a{}"),
      "img/logo.png": new Uint8Array([0, 255, 128]),
    };
    const back = unzipPack(zipPack("brand", files));
    expect(back).toEqual({ id: "brand", files });

    const theme = await load(packFS(back.id, back.files), "brand");
    expect(theme.assets).toEqual({ logo: "data:image/png;base64,AP+A" });
  });

  test("files may sit at the root of the archive", () => {
    const zip = zipSync({ "theme.json": manifest(), "theme.css": text("") });
    expect(Object.keys(unzipPack(zip).files)).toEqual(["theme.json", "theme.css"]);
  });

  test("what macOS adds is ignored", () => {
    const zip = zipSync({ "b/theme.json": manifest(), "__MACOSX/b/._theme.json": text("x"), "b/.DS_Store": text("x") });
    expect(Object.keys(unzipPack(zip).files)).toEqual(["theme.json"]);
  });

  const rejected: [string, Record<string, Uint8Array>, string][] = [
    ["a path that climbs out", { "b/theme.json": manifest(), "../evil.css": text("") }, "invalid path"],
    ["an absolute path", { "/theme.json": manifest() }, "invalid path"],
    ["a script", { "b/theme.json": manifest(), "b/main.js": text("") }, "unsupported file type"],
    ["two packs", { "a/theme.json": manifest(), "b/theme.json": manifest() }, "exactly one theme.json"],
    ["no pack", { "readme.md": text("") }, "exactly one theme.json"],
    ["a stray file", { "b/theme.json": manifest(), "other/x.css": text("") }, "outside the pack folder"],
    ["an id that is a path", { "theme.json": manifest({ id: "../../plugins/x" }) }, "no valid id"],
    ["an internal id", { "theme.json": manifest({ id: "_base" }) }, "no valid id"],
    ["a decompression bomb", { "b/theme.json": manifest(), "b/x.svg": new Uint8Array(21 * 1024 * 1024) }, "too large"],
  ];
  for (const [name, files, error] of rejected) {
    test(`rejects ${name}`, () => {
      expect(() => unzipPack(zipSync(files))).toThrow(error);
    });
  }

  test("rejects something that is not a .zip", () => {
    expect(() => unzipPack(text("hello"))).toThrow();
  });
});
