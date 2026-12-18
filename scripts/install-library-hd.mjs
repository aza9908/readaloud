// Installs the super-resolved library pictures (branch assets/bookser-sr, sr/output/library-hd/, produced by
// .github/workflows/library-hd.yml with Real-ESRGAN x4plus) into public/library-hd/ and lists their keys in
// src/lib/libraryHd.json. Only keys with both 1600 and 2400 files are listed, so srcset never points at a
// missing file. Usage: git fetch origin assets/bookser-sr && node scripts/install-library-hd.mjs
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync, readdirSync, readFileSync, rmSync } from "node:fs";
const ref = process.argv[2] || "origin/assets/bookser-sr";
const files = execFileSync("git", ["ls-tree", "--name-only", ref, "sr/output/library-hd/"], { encoding: "utf8" }).split("\n").filter(Boolean);
mkdirSync("public/library-hd", { recursive: true });
for (const path of files) writeFileSync("public/library-hd/" + path.split("/").pop(), execFileSync("git", ["show", `${ref}:${path}`], { maxBuffer: 1 << 28 }));
const have = new Set(readdirSync("public/library-hd"));
const library = new Set(readdirSync("src/assets/library").map(f => f.replace(/\.webp$/, "")));
// Pictures where x4plus invented detail (faces, letter-like patterns) stay at 960 px: the browser scales them.
const excluded = new Set(JSON.parse(readFileSync("scripts/library-hd-exclude.json", "utf8")).map(e => e.key));
for (const k of excluded) for (const w of [1600, 2400]) rmSync(`public/library-hd/${k}-${w}.webp`, { force: true });
const keys = [...library].filter(k => !excluded.has(k) && have.has(`${k}-1600.webp`) && have.has(`${k}-2400.webp`)).sort();
writeFileSync("src/lib/libraryHd.json", JSON.stringify(keys) + "\n");
console.log(`${keys.length}/${library.size} library pictures have HD renditions`);
