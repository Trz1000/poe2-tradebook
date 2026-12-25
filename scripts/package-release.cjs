const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const ROOT = path.resolve(__dirname, "..");
const cliArgs = process.argv.slice(2).filter((a) => a !== "--");
const version = cliArgs[0];
if (!version || !/^\d+\.\d+\.\d+$/.test(version)) {
  console.error("Usage: node scripts/package-release.cjs <semver> (e.g. 1.0.0)");
  process.exit(1);
}

function run(cmd, args, opts = {}) {
  console.log(`> ${cmd} ${args.join(" ")}`);
  const res = spawnSync(cmd, args, {
    cwd: ROOT,
    stdio: "inherit",
    shell: process.platform === "win32",
    ...opts
  });
  if (res.status !== 0) {
    process.exit(res.status || 1);
  }
}

// 1) Validate whats-new.ts contains version and en.ts parses appName
const whatsNew = fs.readFileSync(path.join(ROOT, "src/lib/whats-new.ts"), "utf8");
if (!whatsNew.includes(`version: "${version}"`)) {
  console.error(`src/lib/whats-new.ts is missing release notes for version "${version}".`);
  process.exit(1);
}
const enStrings = fs.readFileSync(path.join(ROOT, "src/lib/i18n/en.ts"), "utf8");
if (!enStrings.includes('appName: "PoE2 TradeBook"')) {
  console.error("src/lib/i18n/en.ts is missing appName.");
  process.exit(1);
}

// 2) Ensure package.json matches version (wxt.config.ts reads dynamically from package.json)
const pkgPath = path.join(ROOT, "package.json");
const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
pkg.version = version;
fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + "\n", "utf8");

// 3) Ensure CHANGELOG.md has entry
const changelogPath = path.join(ROOT, "CHANGELOG.md");
const changelog = fs.readFileSync(changelogPath, "utf8");
if (!changelog.includes(`## [${version}]`)) {
  const today = new Date().toISOString().slice(0, 10);
  const updated = changelog.replace(
    "# Changelog\n",
    `# Changelog\n\n## [${version}] - ${today}\n\n- Release v${version}\n`
  );
  fs.writeFileSync(changelogPath, updated, "utf8");
}

// 4) Run full checks
run("corepack", ["pnpm", "run", "typecheck"]);
run("corepack", ["pnpm", "test"]);
run("corepack", ["pnpm", "run", "build:chrome"]);
run("node", ["scripts/verify-build.cjs", "chrome-mv3"]);

// 5) Archive build/chrome-mv3 to releases/poe2-tradebook-v<version>-chrome.zip
const releasesDir = path.join(ROOT, "releases");
fs.mkdirSync(releasesDir, { recursive: true });
const zipOut = path.join(releasesDir, `poe2-tradebook-v${version}-chrome.zip`);
if (fs.existsSync(zipOut)) fs.unlinkSync(zipOut);

if (process.platform === "win32") {
  const psCmd = `Compress-Archive -Path '${path.join(ROOT, "build", "chrome-mv3", "*")}' -DestinationPath '${zipOut}' -Force`;
  run("powershell", ["-NoProfile", "-Command", psCmd], { shell: false });
} else {
  run("zip", ["-r", zipOut, "."], { cwd: path.join(ROOT, "build", "chrome-mv3") });
}
console.log(`Created release archive: ${zipOut}`);

// 6) Commit and tag v<version>
run("git", ["add", "-A"]);
const diffCheck = spawnSync("git", ["diff", "--cached", "--quiet"], { cwd: ROOT });
if (diffCheck.status !== 0) {
  run("git", ["commit", "-m", `release: v${version}`], { shell: false });
}
const tagName = `v${version}`;
const tagExists = spawnSync("git", ["rev-parse", tagName], { cwd: ROOT, stdio: "ignore" });
if (tagExists.status !== 0) {
  run("git", ["tag", "-a", tagName, "-m", `PoE2 TradeBook ${tagName}`], { shell: false });
}
console.log(`Release ${tagName} complete!`);
