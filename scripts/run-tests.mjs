import { readdirSync, rmSync, mkdirSync } from "node:fs";
import { join, resolve, relative } from "node:path";
import { spawnSync } from "node:child_process";
import { build } from "esbuild";

const ROOT = resolve(import.meta.dirname, "..");
const TESTS_DIR = join(ROOT, "tests");
const OUT_DIR = join(ROOT, ".wxt", "test-dist");

function discoverTests(dir) {
  const results = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...discoverTests(full));
    } else if (entry.isFile() && /\.test\.ts$/.test(entry.name)) {
      results.push(full);
    }
  }
  return results.sort();
}

const files = discoverTests(TESTS_DIR);
if (files.length === 0) {
  console.error("No test files found in tests/");
  process.exit(1);
}

rmSync(OUT_DIR, { recursive: true, force: true });
mkdirSync(OUT_DIR, { recursive: true });

const builtFiles = [];
for (const file of files) {
  const rel = relative(TESTS_DIR, file).replace(/\.ts$/, ".mjs");
  const outfile = join(OUT_DIR, rel);
  await build({
    entryPoints: [file],
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node22",
    outfile,
    alias: {
      "@": join(ROOT, "src"),
      "~": ROOT
    },
    packages: "external",
    sourcemap: "inline"
  });
  builtFiles.push(outfile);
}

console.log(`Discovered ${builtFiles.length} test suite(s):`);
for (const f of builtFiles) console.log(`  - ${relative(OUT_DIR, f)}`);

const run = spawnSync(process.execPath, ["--test", ...builtFiles], {
  cwd: ROOT,
  stdio: "inherit"
});

process.exit(run.status ?? 1);
