const fs = require("node:fs");
const path = require("node:path");

const target = process.argv[2] || "chrome-mv3";
const ROOT = path.resolve(__dirname, "..");
const BUILD_DIR = path.join(ROOT, "build", target);

const BUDGETS = {
  maxJsChunkBytes: 450 * 1024, // 450 KB per JS chunk
  maxCssChunkBytes: 80 * 1024, // 80 KB per CSS chunk
  maxTotalJsCssBytes: 900 * 1024 // 900 KB total JS+CSS across all entrypoints
};

function walkFiles(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full));
    else out.push(full);
  }
  return out;
}

if (!fs.existsSync(BUILD_DIR)) {
  console.error(`Build directory missing: ${BUILD_DIR}`);
  process.exit(1);
}

const manifestPath = path.join(BUILD_DIR, "manifest.json");
if (!fs.existsSync(manifestPath)) {
  console.error(`manifest.json missing in ${BUILD_DIR}`);
  process.exit(1);
}

const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
if (manifest.manifest_version !== 3) {
  console.error(`Expected manifest_version 3, got ${manifest.manifest_version}`);
  process.exit(1);
}

// Chrome Web Store manifest field length limits
const CWS_LIMITS = {
  name: 75,
  short_name: 12,
  description: 132
};
if (typeof manifest.name !== "string" || manifest.name.length === 0 || manifest.name.length > CWS_LIMITS.name) {
  console.error(
    `Invalid manifest.name length (${manifest.name?.length ?? 0}): Chrome Web Store requires 1-${CWS_LIMITS.name} chars.`
  );
  process.exit(1);
}
if (manifest.short_name !== undefined && (typeof manifest.short_name !== "string" || manifest.short_name.length > CWS_LIMITS.short_name)) {
  console.error(
    `Invalid manifest.short_name length (${manifest.short_name?.length ?? 0}): Chrome recommends <= ${CWS_LIMITS.short_name} chars.`
  );
  process.exit(1);
}
if (typeof manifest.description !== "string" || manifest.description.length === 0 || manifest.description.length > CWS_LIMITS.description) {
  console.error(
    `Invalid manifest.description length (${manifest.description?.length ?? 0}): Chrome Web Store requires 1-${CWS_LIMITS.description} chars.`
  );
  process.exit(1);
}

// Chrome MV3 requires web_accessible_resources[].matches to be origin-only ("/*" path or "<all_urls>")
for (const [idx, entry] of (manifest.web_accessible_resources || []).entries()) {
  for (const pattern of entry.matches || []) {
    if (pattern !== "<all_urls>" && !/^(?:https?|wss?|\*):\/\/[^/]+\/\*$/.test(pattern)) {
      console.error(
        `Invalid web_accessible_resources[${idx}].matches pattern "${pattern}": Chrome MV3 requires origin-only "/*" path.`
      );
      process.exit(1);
    }
  }
}

// Verify no CSS file is injected into BOTH MAIN and ISOLATED content scripts
const csList = manifest.content_scripts || [];
const cssByWorld = { MAIN: new Set(), ISOLATED: new Set() };
for (const cs of csList) {
  const world = cs.world === "MAIN" ? "MAIN" : "ISOLATED";
  for (const css of cs.css || []) {
    cssByWorld[world].add(css);
  }
}
const dupCss = [...cssByWorld.MAIN].filter((c) => cssByWorld.ISOLATED.has(c));
if (dupCss.length > 0) {
  console.error(`Duplicate CSS injected across MAIN and ISOLATED worlds: ${dupCss.join(", ")}`);
  process.exit(1);
}

// Verify NO base64-inlined webp images inside JS chunks
const files = walkFiles(BUILD_DIR);
let totalJsCss = 0;
let failed = false;

console.log(`Bundle report for build/${target}:`);
for (const file of files) {
  if (!/\.(js|mjs|css)$/.test(file)) continue;
  const rel = path.relative(BUILD_DIR, file).replace(/\\/g, "/");
  const stat = fs.statSync(file);
  const size = stat.size;
  totalJsCss += size;
  const isCss = rel.endsWith(".css");
  const limit = isCss ? BUDGETS.maxCssChunkBytes : BUDGETS.maxJsChunkBytes;
  const status = size <= limit ? "OK" : "OVER";
  console.log(`  [${status}] ${rel}: ${(size / 1024).toFixed(1)} KB (limit ${(limit / 1024).toFixed(0)} KB)`);
  if (size > limit) failed = true;

  if (!isCss) {
    const content = fs.readFileSync(file, "utf8");
    const webpDataCount = (content.match(/data:image\/webp;base64,/g) || []).length;
    if (webpDataCount > 0) {
      console.error(`  [OVER] ${rel} contains ${webpDataCount} base64-inlined webp asset(s)!`);
      failed = true;
    }
  }
}

console.log(`  Total JS+CSS: ${(totalJsCss / 1024).toFixed(1)} KB (limit ${(BUDGETS.maxTotalJsCssBytes / 1024).toFixed(0)} KB)`);
if (totalJsCss > BUDGETS.maxTotalJsCssBytes) {
  failed = true;
}

if (failed) {
  process.exit(1);
}
console.log("Bundle budget & manifest checks passed.");
