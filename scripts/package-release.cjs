const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const ROOT = path.resolve(__dirname, "..");
const SEMVER_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const SECTION_MAP = new Map([
  ["added", "Added"],
  ["changed", "Changed"],
  ["fixed", "Fixed"]
]);

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function normalizeSection(raw) {
  if (typeof raw !== "string") {
    throw new Error(`Invalid changelog section: expected Added, Changed, or Fixed.`);
  }
  const normalized = SECTION_MAP.get(raw.trim().toLowerCase());
  if (!normalized) {
    throw new Error(`Invalid changelog section "${raw}". Expected Added, Changed, or Fixed.`);
  }
  return normalized;
}

function printUsage() {
  console.log(
    [
      "Usage: node scripts/package-release.cjs <patch|minor|major|X.Y.Z> [options]",
      "",
      "Options:",
      "  --push                  Push branch and tag atomically, then watch Release CI",
      "  --no-watch              Skip watching GitHub Actions workflow after --push",
      "  --no-commit             Bump, verify, build, and zip without committing or tagging",
      "  --dry-run               Validate state and print release plan without side effects",
      "  -m, --message <text>    Optional commit subject suffix (release: vX.Y.Z - <text>)",
      "  --headline <text>       Headline for newly generated whats-new.ts entry",
      "  --note <text>           Repeatable highlight bullet for whats-new.ts & CHANGELOG.md",
      "  --notes-file <path>     UTF-8 JSON or bullet-line file with release highlights",
      "  --section <name>        Changelog heading: Added | Changed | Fixed",
      "  --allow-branch          Allow releasing from a branch other than main",
      "  --allow-empty           Allow releasing with no diff or commits since last tag",
      "  --extract-notes <ver>   Print CHANGELOG.md body for version <ver> and exit",
      "  -h, --help              Show this help message and exit"
    ].join("\n")
  );
}

function parseArgs(argv) {
  const args = {
    target: null,
    push: false,
    noWatch: false,
    noCommit: false,
    dryRun: false,
    message: null,
    headline: null,
    notes: [],
    notesFile: null,
    section: null,
    allowBranch: false,
    allowEmpty: false,
    extractNotesVersion: null,
    help: false
  };

  function readValue(index, flagName, inlineValue) {
    if (inlineValue !== undefined) {
      return { value: inlineValue, nextIndex: index };
    }
    const next = argv[index + 1];
    if (next === undefined) {
      throw new Error(`Missing value for option ${flagName}.`);
    }
    return { value: next, nextIndex: index + 1 };
  }

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === "--") continue;

    if (token === "-h" || token === "--help") {
      args.help = true;
      continue;
    }
    if (token === "--push") {
      args.push = true;
      continue;
    }
    if (token === "--no-watch") {
      args.noWatch = true;
      continue;
    }
    if (token === "--no-commit") {
      args.noCommit = true;
      continue;
    }
    if (token === "--dry-run") {
      args.dryRun = true;
      continue;
    }
    if (token === "--allow-branch") {
      args.allowBranch = true;
      continue;
    }
    if (token === "--allow-empty") {
      args.allowEmpty = true;
      continue;
    }

    const eqIdx = token.indexOf("=");
    const flag = eqIdx !== -1 && token.startsWith("-") ? token.slice(0, eqIdx) : token;
    const inlineValue = eqIdx !== -1 && token.startsWith("-") ? token.slice(eqIdx + 1) : undefined;

    if (flag === "-m" || flag === "--message") {
      const res = readValue(i, flag, inlineValue);
      args.message = res.value;
      i = res.nextIndex;
      continue;
    }
    if (flag === "--headline") {
      const res = readValue(i, flag, inlineValue);
      args.headline = res.value;
      i = res.nextIndex;
      continue;
    }
    if (flag === "--note") {
      const res = readValue(i, flag, inlineValue);
      args.notes.push(res.value);
      i = res.nextIndex;
      continue;
    }
    if (flag === "--notes-file") {
      const res = readValue(i, flag, inlineValue);
      args.notesFile = res.value;
      i = res.nextIndex;
      continue;
    }
    if (flag === "--section") {
      const res = readValue(i, flag, inlineValue);
      args.section = normalizeSection(res.value);
      i = res.nextIndex;
      continue;
    }
    if (flag === "--extract-notes") {
      const res = readValue(i, flag, inlineValue);
      if (!SEMVER_RE.test(res.value)) {
        throw new Error(`Invalid version for --extract-notes: "${res.value}". Expected X.Y.Z.`);
      }
      args.extractNotesVersion = res.value;
      i = res.nextIndex;
      continue;
    }

    if (token.startsWith("-")) {
      throw new Error(`Unknown option: ${token}`);
    }
    if (args.target !== null) {
      throw new Error(`Unexpected extra argument: ${token}`);
    }
    args.target = token;
  }

  return args;
}

function resolveTargetVersion(currentVersion, bumpOrVersion) {
  const currentMatch = SEMVER_RE.exec(String(currentVersion));
  if (!currentMatch) {
    throw new Error(`Invalid current version "${currentVersion}". Expected X.Y.Z.`);
  }
  const major = Number(currentMatch[1]);
  const minor = Number(currentMatch[2]);
  const patch = Number(currentMatch[3]);

  if (bumpOrVersion === "patch") return `${major}.${minor}.${patch + 1}`;
  if (bumpOrVersion === "minor") return `${major}.${minor + 1}.0`;
  if (bumpOrVersion === "major") return `${major + 1}.0.0`;
  if (typeof bumpOrVersion === "string" && SEMVER_RE.test(bumpOrVersion)) {
    return bumpOrVersion;
  }
  throw new Error(
    `Invalid version target "${bumpOrVersion}". Expected patch, minor, major, or exact X.Y.Z.`
  );
}

function formatLocalDate(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function parseNotesFileContent(rawText) {
  const cleaned = String(rawText).replace(/^\uFEFF/, "");
  const trimmed = cleaned.trim();
  if (!trimmed) {
    return { highlights: [] };
  }

  if (trimmed.startsWith("{")) {
    let parsed;
    try {
      parsed = JSON.parse(trimmed);
    } catch (err) {
      throw new Error(`Failed to parse JSON notes file: ${err.message}`);
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("JSON notes file must be an object with a highlights array.");
    }
    if (!Array.isArray(parsed.highlights)) {
      throw new Error('JSON notes file must include a "highlights" string array.');
    }
    const highlights = parsed.highlights.map((item) => {
      if (typeof item !== "string") {
        throw new Error("Every item in JSON notes file highlights must be a string.");
      }
      return item.trim();
    }).filter(Boolean);

    const result = { highlights };
    if (parsed.headline !== undefined && parsed.headline !== null) {
      if (typeof parsed.headline !== "string") {
        throw new Error('JSON notes file "headline" must be a string.');
      }
      const headline = parsed.headline.trim();
      if (headline) result.headline = headline;
    }
    if (parsed.section !== undefined && parsed.section !== null) {
      result.section = normalizeSection(parsed.section);
    }
    return result;
  }

  const highlights = trimmed
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => line.replace(/^[-*]\s+/, "").trim())
    .filter(Boolean);

  return { highlights };
}

function normalizeHighlights(highlights) {
  if (!Array.isArray(highlights)) return [];
  return highlights
    .map((item) => (typeof item === "string" ? item.trim() : ""))
    .filter(Boolean);
}

function updateWhatsNewSource(source, { version, date, headline, highlights }) {
  const currentVersionRe = /export const CURRENT_VERSION = "([^"]*)";/;
  const hasEntryRe = new RegExp(`^\\s*version:\\s*${escapeRegExp(JSON.stringify(version))}\\s*,?\\s*$`, "m");
  const normalized = source.replace(/\r\n/g, "\n");

  const currentMatch = currentVersionRe.exec(normalized);
  if (!currentMatch) {
    throw new Error("Could not locate CURRENT_VERSION export in src/lib/whats-new.ts.");
  }

  const hasEntry = hasEntryRe.test(normalized);
  if (hasEntry && currentMatch[1] === version) {
    return source;
  }

  let updated = normalized.replace(
    currentVersionRe,
    `export const CURRENT_VERSION = ${JSON.stringify(version)};`
  );

  if (hasEntry) {
    return updated;
  }

  const cleanHighlights = normalizeHighlights(highlights);
  if (cleanHighlights.length === 0) {
    throw new Error(
      `src/lib/whats-new.ts is missing release notes for version "${version}". Provide --note or --notes-file with at least one highlight.`
    );
  }

  const cleanHeadline =
    typeof headline === "string" && headline.trim() ? headline.trim() : `PoE2 TradeBook v${version}`;
  const cleanDate = typeof date === "string" && date.trim() ? date.trim() : formatLocalDate();

  const highlightLines = cleanHighlights
    .map((item) => `      ${JSON.stringify(item)}`)
    .join(",\n");
  const entry = [
    "  {",
    `    version: ${JSON.stringify(version)},`,
    `    date: ${JSON.stringify(cleanDate)},`,
    `    headline: ${JSON.stringify(cleanHeadline)},`,
    "    highlights: [",
    highlightLines,
    "    ]",
    "  }"
  ].join("\n");

  const listHeaderRe = /(export const WHATS_NEW(?:\s*:\s*ReleaseNote\[\])?\s*=\s*\[)/;
  const headerMatch = listHeaderRe.exec(updated);
  if (!headerMatch) {
    throw new Error("Could not locate WHATS_NEW array in src/lib/whats-new.ts.");
  }

  const afterOpenIdx = headerMatch.index + headerMatch[0].length;
  const remainder = updated.slice(afterOpenIdx);
  const isEmptyArray = /^\s*\]/.test(remainder);

  if (isEmptyArray) {
    updated = `${updated.slice(0, afterOpenIdx)}\n${entry}\n${remainder.replace(/^\s*/, "")}`;
  } else {
    const restWithoutLeadingNewline = remainder.replace(/^\n/, "");
    updated = `${updated.slice(0, afterOpenIdx)}\n${entry},\n${restWithoutLeadingNewline}`;
  }

  return updated;
}

function updateChangelogSource(source, { version, date, section, highlights }) {
  const headingRe = new RegExp(`^## \\[${escapeRegExp(version)}\\](?:\\s|$)`, "m");
  if (headingRe.test(source)) {
    return source;
  }

  const cleanHighlights = normalizeHighlights(highlights);
  if (cleanHighlights.length === 0) {
    throw new Error(
      `CHANGELOG.md is missing an entry for version "${version}". Provide --note or --notes-file with at least one highlight.`
    );
  }

  const resolvedSection = section ? normalizeSection(section) : "Changed";
  const cleanDate = typeof date === "string" && date.trim() ? date.trim() : formatLocalDate();
  const bullets = cleanHighlights.map((item) => `- ${item}`).join("\n");
  const block = `## [${version}] - ${cleanDate}\n\n### ${resolvedSection}\n${bullets}\n`;

  const normalized = source.replace(/\r\n/g, "\n");
  const firstSectionIdx = normalized.search(/^## \[/m);
  if (firstSectionIdx >= 0) {
    return `${normalized.slice(0, firstSectionIdx)}${block}\n${normalized.slice(firstSectionIdx)}`;
  }

  const trimmedEnd = normalized.replace(/\s*$/, "");
  return `${trimmedEnd}\n\n${block}`;
}

function extractChangelogSection(source, version) {
  const normalized = source.replace(/\r\n/g, "\n");
  const headerRe = new RegExp(`^## \\[${escapeRegExp(version)}\\][^\\n]*(?:\\n|$)`, "m");
  const match = headerRe.exec(normalized);
  if (!match) return "";

  const startIdx = match.index + match[0].length;
  const remainder = normalized.slice(startIdx);
  const nextIdx = remainder.search(/^## \[/m);
  const body = nextIdx >= 0 ? remainder.slice(0, nextIdx) : remainder;
  return body.trim();
}

function parseLocalExcludePatterns(rawText) {
  if (!rawText) return [];
  return String(rawText)
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .map((line) => line.trim().replace(/\\/g, "/"))
    .filter((line) => line && !line.startsWith("#") && !line.startsWith("!"));
}

function readLocalExcludePatterns() {
  try {
    const res = captureCommand("git", ["rev-parse", "--git-path", "info/exclude"]);
    if (res.status !== 0 || !res.stdout.trim()) return [];
    const excludePath = path.resolve(ROOT, res.stdout.trim());
    if (!fs.existsSync(excludePath)) return [];
    return parseLocalExcludePatterns(fs.readFileSync(excludePath, "utf8"));
  } catch {
    return [];
  }
}

function globToRegExpSource(glob) {
  let re = "";
  for (let i = 0; i < glob.length; i += 1) {
    const ch = glob[i];
    if (ch === "*") {
      if (glob[i + 1] === "*") {
        if (glob[i + 2] === "/") {
          re += "(?:.*/)?";
          i += 2;
        } else {
          re += ".*";
          i += 1;
        }
      } else {
        re += "[^/]*";
      }
    } else if (ch === "?") {
      re += "[^/]";
    } else {
      re += escapeRegExp(ch);
    }
  }
  return re;
}

function compileLocalExcludeMatcher(rawPattern) {
  const normalized = String(rawPattern ?? "").trim().replace(/\\/g, "/");
  if (!normalized || normalized.startsWith("#") || normalized.startsWith("!")) {
    return null;
  }

  const isDir = normalized.endsWith("/");
  const hasLeadingSlash = normalized.startsWith("/");
  const body = normalized.replace(/^\/+/, "").replace(/\/+$/, "");
  if (!body) return null;

  const matchPath = hasLeadingSlash || body.includes("/");
  const bodyRe = globToRegExpSource(body);

  if (isDir) {
    const dirRe = new RegExp(matchPath ? `^${bodyRe}/` : `(?:^|/)${bodyRe}/`, "i");
    return (normalizedPath) => dirRe.test(normalizedPath);
  }

  const fileRe = new RegExp(`^${bodyRe}$`, "i");
  return (normalizedPath, baseName) =>
    matchPath ? fileRe.test(normalizedPath) : fileRe.test(baseName);
}

function findForbiddenStagedFiles(stagedPaths, localExcludePatterns = []) {
  const matchers = Array.isArray(localExcludePatterns)
    ? localExcludePatterns.map(compileLocalExcludeMatcher).filter(Boolean)
    : [];

  return stagedPaths.filter((entry) => {
    const normalizedPath = String(entry).replace(/\\/g, "/").replace(/^\.\//, "").replace(/^\/+/, "");
    const base = path.posix.basename(normalizedPath);
    const baseLower = base.toLowerCase();
    if (baseLower === ".env" || baseLower.startsWith(".env.")) {
      return true;
    }
    return matchers.some((match) => match(normalizedPath, base));
  });
}

function runCommand(cmd, args, opts = {}) {
  console.log(`> ${cmd} ${args.join(" ")}`);
  const res = spawnSync(cmd, args, {
    cwd: ROOT,
    stdio: "inherit",
    shell: false,
    ...opts
  });
  if (res.error) {
    throw new Error(`Failed to execute ${cmd}: ${res.error.message}`);
  }
  if (res.status !== 0) {
    throw new Error(`Command failed with exit code ${res.status ?? 1}: ${cmd} ${args.join(" ")}`);
  }
}

function captureCommand(cmd, args, opts = {}) {
  const res = spawnSync(cmd, args, {
    cwd: ROOT,
    encoding: "utf8",
    shell: false,
    ...opts
  });
  if (res.error) {
    throw new Error(`Failed to execute ${cmd}: ${res.error.message}`);
  }
  return res;
}

function sleepMs(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function ensureNoInProgressGitOp() {
  const gitDirRes = captureCommand("git", ["rev-parse", "--git-dir"]);
  if (gitDirRes.status !== 0) {
    throw new Error("Not inside a valid git repository.");
  }
  const gitDir = path.resolve(ROOT, gitDirRes.stdout.trim());
  const markers = ["MERGE_HEAD", "rebase-merge", "rebase-apply", "CHERRY_PICK_HEAD"];
  for (const marker of markers) {
    if (fs.existsSync(path.join(gitDir, marker))) {
      throw new Error(`Cannot release while a git operation is in progress (${marker}).`);
    }
  }
}

function getCurrentBranch() {
  const res = captureCommand("git", ["branch", "--show-current"]);
  if (res.status !== 0) {
    throw new Error("Failed to determine current git branch.");
  }
  return res.stdout.trim();
}

function createChromeZip(sourceDir, zipOut) {
  fs.mkdirSync(path.dirname(zipOut), { recursive: true });
  if (fs.existsSync(zipOut)) fs.unlinkSync(zipOut);

  if (process.platform === "win32") {
    const psScript = [
      "$ErrorActionPreference = 'Stop'",
      "Add-Type -AssemblyName System.IO.Compression",
      "Add-Type -AssemblyName System.IO.Compression.FileSystem",
      "$src = [System.IO.Path]::GetFullPath($env:PTB_ZIP_SRC)",
      "$dest = [System.IO.Path]::GetFullPath($env:PTB_ZIP_DEST)",
      "if (Test-Path -LiteralPath $dest) { Remove-Item -LiteralPath $dest -Force }",
      "$zip = [System.IO.Compression.ZipFile]::Open($dest, [System.IO.Compression.ZipArchiveMode]::Create)",
      "try {",
      "  $prefixLen = $src.TrimEnd('\\', '/').Length + 1",
      "  Get-ChildItem -LiteralPath $src -Recurse -File | ForEach-Object {",
      "    $rel = $_.FullName.Substring($prefixLen).Replace('\\', '/')",
      "    [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $_.FullName, $rel, [System.IO.Compression.CompressionLevel]::Optimal) | Out-Null",
      "  }",
      "} catch {",
      "  if ($zip) { $zip.Dispose(); $zip = $null }",
      "  if (Test-Path -LiteralPath $dest) { Remove-Item -LiteralPath $dest -Force }",
      "  throw",
      "} finally {",
      "  if ($zip) { $zip.Dispose(); $zip = $null }",
      "}"
    ].join("\n");

    runCommand("powershell", ["-NoProfile", "-Command", psScript], {
      env: {
        ...process.env,
        PTB_ZIP_SRC: sourceDir,
        PTB_ZIP_DEST: zipOut
      }
    });
  } else {
    runCommand("zip", ["-r", zipOut, "."], { cwd: sourceDir });
  }
}

const RETRYABLE_FS_CODES = new Set(["UNKNOWN", "EBUSY", "EPERM", "EACCES"]);

function writeFileSyncWithRetry(filePath, content, maxAttempts = 5) {
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      fs.writeFileSync(filePath, content, "utf8");
      return;
    } catch (err) {
      if (!RETRYABLE_FS_CODES.has(err?.code) || attempt === maxAttempts) {
        throw err;
      }
      sleepMs(100 * 2 ** (attempt - 1));
    }
  }
}

function rollbackFiles(modifiedFiles) {
  for (const file of modifiedFiles) {
    try {
      writeFileSyncWithRetry(file.path, file.original);
      console.error(`Rolled back ${path.relative(ROOT, file.path)}`);
    } catch (restoreErr) {
      console.error(`Failed to roll back ${file.path}: ${restoreErr.message}`);
    }
  }
}

function watchReleaseWorkflow(tagName) {
  const ghCheck = spawnSync("gh", ["--version"], { cwd: ROOT, stdio: "ignore", shell: false });
  if (ghCheck.error || ghCheck.status !== 0) {
    console.warn("Warning: GitHub CLI (gh) is not available; skipping Release workflow watch.");
    return null;
  }

  let runId = null;
  for (let attempt = 1; attempt <= 15; attempt += 1) {
    const listRes = captureCommand("gh", [
      "run",
      "list",
      "--workflow",
      "release.yml",
      "--branch",
      tagName,
      "--limit",
      "1",
      "--json",
      "databaseId,status,conclusion,url"
    ]);
    if (listRes.status === 0 && listRes.stdout.trim()) {
      const runs = JSON.parse(listRes.stdout);
      if (Array.isArray(runs) && runs.length > 0 && runs[0].databaseId) {
        runId = runs[0].databaseId;
        break;
      }
    }
    if (attempt < 15) sleepMs(2000);
  }

  if (!runId) {
    console.warn(
      `Warning: Release workflow run for ${tagName} did not appear after 30s. Check GitHub Actions manually.`
    );
    return null;
  }

  runCommand("gh", ["run", "watch", String(runId), "--exit-status"]);

  const viewRes = captureCommand("gh", ["release", "view", tagName, "--json", "url,assets"]);
  if (viewRes.status === 0 && viewRes.stdout.trim()) {
    const releaseInfo = JSON.parse(viewRes.stdout);
    const assetNames = Array.isArray(releaseInfo.assets)
      ? releaseInfo.assets.map((a) => a.name).join(", ")
      : "";
    console.log(`GitHub Release URL: ${releaseInfo.url}`);
    if (assetNames) console.log(`Release assets: ${assetNames}`);
    return releaseInfo.url || null;
  }
  return null;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    printUsage();
    return;
  }

  if (args.extractNotesVersion) {
    const changelogPath = path.join(ROOT, "CHANGELOG.md");
    const raw = fs.readFileSync(changelogPath, "utf8");
    const notes = extractChangelogSection(raw, args.extractNotesVersion);
    if (notes) process.stdout.write(`${notes}\n`);
    return;
  }

  if (!args.target) {
    printUsage();
    throw new Error("Missing version target (<patch|minor|major|X.Y.Z>).");
  }

  const pkgPath = path.join(ROOT, "package.json");
  const whatsNewPath = path.join(ROOT, "src/lib/whats-new.ts");
  const changelogPath = path.join(ROOT, "CHANGELOG.md");
  const enStringsPath = path.join(ROOT, "src/lib/i18n/en.ts");

  const originalPkgRaw = fs.readFileSync(pkgPath, "utf8");
  const originalWhatsNewRaw = fs.readFileSync(whatsNewPath, "utf8");
  const originalChangelogRaw = fs.readFileSync(changelogPath, "utf8");

  const pkg = JSON.parse(originalPkgRaw);
  const currentVersion = pkg.version;
  const targetVersion = resolveTargetVersion(currentVersion, args.target);
  const tagName = `v${targetVersion}`;
  const date = formatLocalDate();

  const enStrings = fs.readFileSync(enStringsPath, "utf8");
  if (!enStrings.includes('appName: "PoE2 TradeBook"')) {
    throw new Error('src/lib/i18n/en.ts is missing appName: "PoE2 TradeBook".');
  }

  const fileNotes = args.notesFile
    ? parseNotesFileContent(fs.readFileSync(path.resolve(ROOT, args.notesFile), "utf8"))
    : { highlights: [] };

  const highlights = [...fileNotes.highlights, ...args.notes]
    .map((item) => item.trim())
    .filter(Boolean);
  const headline =
    (args.headline && args.headline.trim()) ||
    fileNotes.headline ||
    `PoE2 TradeBook v${targetVersion}`;
  const defaultSection = args.target === "minor" || args.target === "major" ? "Added" : "Changed";
  const section = args.section || fileNotes.section || defaultSection;

  // Validate and compute all file updates in memory before writing anything.
  const nextPkgRaw = JSON.stringify({ ...pkg, version: targetVersion }, null, 2) + "\n";
  const nextWhatsNewRaw = updateWhatsNewSource(originalWhatsNewRaw, {
    version: targetVersion,
    date,
    headline,
    highlights
  });
  const nextChangelogRaw = updateChangelogSource(originalChangelogRaw, {
    version: targetVersion,
    date,
    section,
    highlights
  });

  // Pre-flight git checks.
  ensureNoInProgressGitOp();
  const branch = getCurrentBranch();
  if (!branch) {
    throw new Error("Cannot release from a detached HEAD.");
  }
  if (!args.allowBranch && branch !== "main") {
    throw new Error(
      `Releases must be run from "main" (current branch: "${branch}"). Use --allow-branch to override.`
    );
  }

  const localTagRes = captureCommand("git", ["rev-parse", "--verify", "--quiet", `refs/tags/${tagName}`]);
  if (localTagRes.status === 0) {
    throw new Error(`Local tag ${tagName} already exists.`);
  }

  if (!args.allowEmpty) {
    const statusRes = captureCommand("git", ["status", "--porcelain"]);
    if (statusRes.status !== 0) {
      throw new Error("Failed to check git status.");
    }
    const hasUncommitted = statusRes.stdout.trim().length > 0;
    if (!hasUncommitted) {
      const lastTagRes = captureCommand("git", ["describe", "--tags", "--abbrev=0"]);
      if (lastTagRes.status === 0 && lastTagRes.stdout.trim()) {
        const lastTag = lastTagRes.stdout.trim();
        const aheadRes = captureCommand("git", ["rev-list", "--count", `${lastTag}..HEAD`]);
        if (aheadRes.status === 0 && Number(aheadRes.stdout.trim()) === 0) {
          throw new Error(
            `No uncommitted changes and HEAD is already at ${lastTag}. Use --allow-empty to override.`
          );
        }
      }
    }
  }

  const willPush = args.push && !args.noCommit;
  if (willPush && !args.dryRun) {
    runCommand("git", ["fetch", "origin", branch, "--tags"]);
    const remoteTagRes = captureCommand("git", [
      "ls-remote",
      "--tags",
      "origin",
      `refs/tags/${tagName}`
    ]);
    if (remoteTagRes.status !== 0) {
      throw new Error(`Failed to verify remote tag ${tagName} on origin.`);
    }
    if (remoteTagRes.stdout.trim().length > 0) {
      throw new Error(`Remote tag ${tagName} already exists on origin.`);
    }

    const behindRes = captureCommand("git", ["rev-list", "--count", `HEAD..origin/${branch}`]);
    if (behindRes.status !== 0) {
      throw new Error(`Failed to compare local ${branch} with origin/${branch}.`);
    }
    const behindCount = Number(behindRes.stdout.trim());
    if (behindCount > 0) {
      throw new Error(
        `Local branch "${branch}" is behind origin/${branch} by ${behindCount} commit(s). Pull or rebase first.`
      );
    }
  }

  const commitMessage =
    args.message && args.message.trim()
      ? `release: ${tagName} - ${args.message.trim()}`
      : `release: ${tagName}`;
  const zipOut = path.join(ROOT, "releases", `poe2-tradebook-${tagName}-chrome.zip`);

  const plannedChanges = [
    ["package.json", nextPkgRaw !== originalPkgRaw],
    ["src/lib/whats-new.ts", nextWhatsNewRaw !== originalWhatsNewRaw],
    ["CHANGELOG.md", nextChangelogRaw !== originalChangelogRaw]
  ];

  if (args.dryRun) {
    console.log("Dry-run release plan:");
    console.log(`  Version:  ${currentVersion} -> ${targetVersion} (${tagName})`);
    console.log(`  Branch:   ${branch}`);
    console.log(
      `  Mode:     ${args.noCommit ? "no-commit" : willPush ? `commit + tag + push${args.noWatch ? " (no-watch)" : " + watch"}` : "commit + tag (local)"}`
    );
    console.log(`  Commit:   ${commitMessage}`);
    console.log(`  Archive:  ${path.relative(ROOT, zipOut).replace(/\\/g, "/")}`);
    console.log("  Files:");
    for (const [label, changed] of plannedChanges) {
      console.log(`    - ${label}: ${changed ? "update" : "unchanged"}`);
    }
    if (willPush) {
      console.log(
        `  Remote:   will fetch origin/${branch} & tags, check remote tag ${tagName}, check behind=0, atomic push, ${args.noWatch ? "skip watch" : "watch release.yml"}`
      );
    }
    console.log("Dry run passed. No files, git state, or remotes were modified.");
    return;
  }

  const modifiedFiles = [];
  const filePlans = [
    { path: pkgPath, original: originalPkgRaw, next: nextPkgRaw },
    { path: whatsNewPath, original: originalWhatsNewRaw, next: nextWhatsNewRaw },
    { path: changelogPath, original: originalChangelogRaw, next: nextChangelogRaw }
  ];

  const shellForCorepack = process.platform === "win32";
  const buildDir = path.join(ROOT, "build", "chrome-mv3");

  try {
    for (const plan of filePlans) {
      if (plan.next !== plan.original) {
        writeFileSyncWithRetry(plan.path, plan.next);
        modifiedFiles.push({ path: plan.path, original: plan.original });
      }
    }

    runCommand("corepack", ["pnpm", "run", "typecheck"], { shell: shellForCorepack });
    runCommand("corepack", ["pnpm", "test"], { shell: shellForCorepack });
    runCommand("corepack", ["pnpm", "run", "build:chrome"], { shell: shellForCorepack });
    runCommand("node", ["scripts/verify-build.cjs", "chrome-mv3"]);

    const manifestPath = path.join(buildDir, "manifest.json");
    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    if (manifest.version !== targetVersion) {
      throw new Error(
        `Built manifest version (${manifest.version}) does not match target version (${targetVersion}).`
      );
    }

    createChromeZip(buildDir, zipOut);
    console.log(`Created release archive: ${zipOut}`);
  } catch (err) {
    rollbackFiles(modifiedFiles);
    throw err;
  }

  if (args.noCommit) {
    console.log("");
    console.log(`Release ${tagName} built locally (--no-commit).`);
    console.log(`  Version: ${tagName}`);
    console.log("  Build:   build/chrome-mv3");
    console.log(`  Zip:     ${path.relative(ROOT, zipOut).replace(/\\/g, "/")}`);
    return;
  }

  runCommand("git", ["add", "-A"]);
  const stagedRes = captureCommand("git", ["diff", "--cached", "--name-only"]);
  if (stagedRes.status !== 0) {
    throw new Error("Failed to inspect staged files.");
  }
  const stagedPaths = stagedRes.stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const forbidden = findForbiddenStagedFiles(stagedPaths, readLocalExcludePatterns());
  if (forbidden.length > 0) {
    captureCommand("git", ["reset", "HEAD"]);
    rollbackFiles(modifiedFiles);
    throw new Error(
      `Refusing to commit forbidden local-only file(s) (unstaged and rolled back automatically): ${forbidden.join(", ")}`
    );
  }

  const diffQuiet = spawnSync("git", ["diff", "--cached", "--quiet"], { cwd: ROOT, shell: false });
  if (diffQuiet.status !== 0) {
    runCommand("git", ["commit", "-m", commitMessage]);
  }

  runCommand("git", ["tag", "-a", tagName, "-m", `PoE2 TradeBook ${tagName}`]);

  const shortShaRes = captureCommand("git", ["rev-parse", "--short", "HEAD"]);
  const shortSha = shortShaRes.status === 0 ? shortShaRes.stdout.trim() : "unknown";

  let releaseUrl = null;
  if (args.push) {
    runCommand("git", ["push", "--atomic", "origin", branch, tagName]);
    if (!args.noWatch) {
      releaseUrl = watchReleaseWorkflow(tagName);
    }
  }

  console.log("");
  console.log(`Release ${tagName} complete!`);
  console.log(`  Version: ${tagName}`);
  console.log(`  Commit:  ${shortSha}`);
  console.log("  Build:   build/chrome-mv3");
  console.log(`  Zip:     ${path.relative(ROOT, zipOut).replace(/\\/g, "/")}`);
  if (args.push) {
    console.log(
      `  Release: ${releaseUrl || `https://github.com/Trz1000/poe2-tradebook/releases/tag/${tagName}`}`
    );
  }
}

module.exports = {
  parseArgs,
  resolveTargetVersion,
  formatLocalDate,
  parseNotesFileContent,
  updateWhatsNewSource,
  updateChangelogSource,
  extractChangelogSection,
  parseLocalExcludePatterns,
  findForbiddenStagedFiles
};

if (require.main === module) {
  try {
    main();
  } catch (err) {
    console.error(`Error: ${err.message}`);
    process.exit(1);
  }
}
