import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";

interface ParsedArgs {
  target: string | null;
  push: boolean;
  noWatch: boolean;
  noCommit: boolean;
  dryRun: boolean;
  message: string | null;
  headline: string | null;
  notes: string[];
  notesFile: string | null;
  section: "Added" | "Changed" | "Fixed" | null;
  allowBranch: boolean;
  allowEmpty: boolean;
  extractNotesVersion: string | null;
  help: boolean;
}

interface ParsedNotesFile {
  headline?: string;
  section?: "Added" | "Changed" | "Fixed";
  highlights: string[];
}

interface PackageReleaseModule {
  parseArgs(argv: string[]): ParsedArgs;
  resolveTargetVersion(currentVersion: string, bumpOrVersion: string): string;
  formatLocalDate(date?: Date): string;
  parseNotesFileContent(rawText: string): ParsedNotesFile;
  updateWhatsNewSource(
    source: string,
    opts: { version: string; date: string; headline?: string; highlights?: string[] }
  ): string;
  updateChangelogSource(
    source: string,
    opts: { version: string; date: string; section?: string; highlights?: string[] }
  ): string;
  extractChangelogSection(source: string, version: string): string;
  parseLocalExcludePatterns(rawText: string): string[];
  findForbiddenStagedFiles(stagedPaths: string[], localExcludePatterns?: string[]): string[];
}

const require = createRequire(import.meta.url);
const {
  parseArgs,
  resolveTargetVersion,
  formatLocalDate,
  parseNotesFileContent,
  updateWhatsNewSource,
  updateChangelogSource,
  extractChangelogSection,
  parseLocalExcludePatterns,
  findForbiddenStagedFiles
} = require(path.resolve(process.cwd(), "scripts/package-release.cjs")) as PackageReleaseModule;

describe("package-release helpers", () => {
  it("resolveTargetVersion bumps semver parts, accepts exact versions, and rejects invalid inputs", () => {
    assert.equal(resolveTargetVersion("1.0.0", "patch"), "1.0.1");
    assert.equal(resolveTargetVersion("1.2.3", "minor"), "1.3.0");
    assert.equal(resolveTargetVersion("1.2.3", "major"), "2.0.0");
    assert.equal(resolveTargetVersion("1.0.0", "2.4.9"), "2.4.9");
    assert.throws(() => resolveTargetVersion("1.0.0", "v1.2.3"), /Invalid version target/);
    assert.throws(() => resolveTargetVersion("1.0.0", "01.2.3"), /Invalid version target/);
    assert.throws(() => resolveTargetVersion("1.0.0", "next"), /Invalid version target/);
    assert.throws(() => resolveTargetVersion("invalid", "patch"), /Invalid current version/);
  });

  it("parseArgs handles release flags, repeatable notes, notes-file, and pnpm separators", () => {
    const parsed = parseArgs([
      "--",
      "patch",
      "--push",
      "-m",
      "fix bug",
      "--notes-file",
      "notes.json",
      "--no-watch",
      "--dry-run",
      "--note",
      "First fix",
      "--note",
      "Second fix",
      "--section",
      "Fixed",
      "--headline",
      "Bugfix Release"
    ]);
    assert.equal(parsed.target, "patch");
    assert.equal(parsed.push, true);
    assert.equal(parsed.message, "fix bug");
    assert.equal(parsed.notesFile, "notes.json");
    assert.equal(parsed.noWatch, true);
    assert.equal(parsed.dryRun, true);
    assert.deepEqual(parsed.notes, ["First fix", "Second fix"]);
    assert.equal(parsed.section, "Fixed");
    assert.equal(parsed.headline, "Bugfix Release");

    const extracted = parseArgs(["--extract-notes", "1.0.0"]);
    assert.equal(extracted.extractNotesVersion, "1.0.0");

    assert.throws(() => parseArgs(["--unknown-flag"]), /Unknown option/);
    assert.throws(() => parseArgs(["patch", "minor"]), /Unexpected extra argument/);
  });

  it("formatLocalDate uses local calendar components", () => {
    const localSample = new Date(2026, 0, 5, 23, 55, 0);
    assert.equal(formatLocalDate(localSample), "2026-01-05");
  });

  it("parseNotesFileContent parses JSON and plain markdown bullet lines (including CRLF and BOM)", () => {
    const fromJson = parseNotesFileContent(
      '\uFEFF{"headline":"PoE2 TradeBook v1.1.0","section":"Added","highlights":["Added ×2 scaling","Fixed — dash"]}'
    );
    assert.deepEqual(fromJson, {
      headline: "PoE2 TradeBook v1.1.0",
      section: "Added",
      highlights: ["Added ×2 scaling", "Fixed — dash"]
    });

    const fromBullets = parseNotesFileContent("\r\n- First item\r\n* Second item\r\n  \r\nThird item\r\n");
    assert.deepEqual(fromBullets, {
      highlights: ["First item", "Second item", "Third item"]
    });
  });

  it("updateWhatsNewSource prepends safely escaped entries, preserves existing ones, and requires highlights", () => {
    const base = [
      "export interface ReleaseNote {",
      "  version: string;",
      "  date: string;",
      "  headline: string;",
      "  highlights: string[];",
      "}",
      "",
      'export const CURRENT_VERSION = "1.0.0";',
      "",
      "export const WHATS_NEW: ReleaseNote[] = [",
      "  {",
      '    version: "1.0.0",',
      '    date: "2026-12-25",',
      '    headline: "Initial",',
      "    highlights: [",
      '      "Base release."',
      "    ]",
      "  }",
      "];"
    ].join("\n");

    const updated = updateWhatsNewSource(base.replace(/\n/g, "\r\n"), {
      version: "1.1.0",
      date: "2026-12-26",
      headline: 'Release "1.1.0" — PoE2 ×2',
      highlights: ['Fixed "quoted" tooltip & live ⚡ badge']
    });
    assert.ok(!updated.includes("\r\n"));
    assert.ok(updated.includes('export const CURRENT_VERSION = "1.1.0";'));
    assert.ok(updated.includes('version: "1.1.0"'));
    assert.ok(updated.includes('headline: "Release \\"1.1.0\\" — PoE2 ×2"'));
    assert.ok(updated.includes('"Fixed \\"quoted\\" tooltip & live ⚡ badge"'));
    assert.ok(updated.indexOf('version: "1.1.0"') < updated.indexOf('version: "1.0.0"'));

    // Preserves existing entry and only updates CURRENT_VERSION
    const bumpOnly = updateWhatsNewSource(
      base.replace('export const CURRENT_VERSION = "1.0.0";', 'export const CURRENT_VERSION = "0.9.0";'),
      { version: "1.0.0", date: "2026-12-26", headline: "Ignored", highlights: [] }
    );
    assert.ok(bumpOnly.includes('export const CURRENT_VERSION = "1.0.0";'));
    assert.ok(!bumpOnly.includes("Ignored"));
    assert.equal(bumpOnly.match(/version: "1\.0\.0"/g)?.length, 1);

    // Throws if version entry is missing and highlights are empty
    assert.throws(
      () => updateWhatsNewSource(base, { version: "1.2.0", date: "2026-12-26", highlights: [] }),
      /missing release notes/
    );
  });

  it("updateChangelogSource inserts before first ## [ preserving intro and leaves existing versions unchanged", () => {
    const changelog = [
      "# Changelog",
      "",
      "All notable changes to **PoE2 TradeBook** are documented in this file.",
      "",
      "## [1.0.0] - 2026-12-25",
      "",
      "### Added",
      "- Initial release."
    ].join("\n");

    const updated = updateChangelogSource(changelog.replace(/\n/g, "\r\n"), {
      version: "1.1.0",
      date: "2026-12-26",
      section: "Added",
      highlights: ["Added unified release script.", "Added CI changelog extraction."]
    });
    assert.ok(!updated.includes("\r\n"));
    const introIdx = updated.indexOf("All notable changes");
    const v110Idx = updated.indexOf("## [1.1.0] - 2026-12-26");
    const v100Idx = updated.indexOf("## [1.0.0] - 2026-12-25");
    assert.ok(introIdx > 0 && introIdx < v110Idx && v110Idx < v100Idx);
    assert.ok(updated.includes("### Added\n- Added unified release script.\n- Added CI changelog extraction.\n\n## [1.0.0]"));

    const crlfExisting = changelog.replace(/\n/g, "\r\n");
    assert.equal(
      updateChangelogSource(crlfExisting, {
        version: "1.0.0",
        date: "2026-12-26",
        section: "Fixed",
        highlights: ["Should not insert"]
      }),
      crlfExisting
    );
  });

  it("extractChangelogSection extracts matching bodies cleanly and returns empty when missing", () => {
    const changelog = [
      "# Changelog",
      "",
      "Intro.",
      "",
      "## [1.1.0] - 2026-12-26",
      "",
      "### Fixed",
      "- Fixed tooltip overlap.",
      "",
      "## [1.0.0] - 2026-12-25",
      "",
      "### Added",
      "- Initial release."
    ].join("\r\n");

    assert.equal(
      extractChangelogSection(changelog, "1.1.0"),
      "### Fixed\n- Fixed tooltip overlap."
    );
    assert.equal(
      extractChangelogSection(changelog, "1.0.0"),
      "### Added\n- Initial release."
    );
    assert.equal(extractChangelogSection(changelog, "9.9.9"), "");
  });

  it("parseLocalExcludePatterns skips blanks, comments, and negations and normalizes slashes", () => {
    const raw = [
      "\uFEFF# Local-only notes",
      "",
      "   ",
      "PRIVATE.md",
      "  !keep.md  ",
      "config\\*.secret",
      "scratch\\",
      "  # inline header comment",
      "docs/local-notes.md"
    ].join("\r\n");

    assert.deepEqual(parseLocalExcludePatterns(raw), [
      "PRIVATE.md",
      "config/*.secret",
      "scratch/",
      "docs/local-notes.md"
    ]);
    assert.deepEqual(parseLocalExcludePatterns(""), []);
  });

  it("findForbiddenStagedFiles always blocks .env files even with no extra patterns", () => {
    const matches = findForbiddenStagedFiles([
      ".env",
      "config/.env.local",
      ".ENV.production",
      "environment.ts",
      "src/lib/whats-new.ts",
      "CHANGELOG.md",
      "scripts/package-release.cjs"
    ]);
    assert.deepEqual(matches, [".env", "config/.env.local", ".ENV.production"]);
  });

  it("findForbiddenStagedFiles matches localExcludePatterns across basename, dir, path, glob, anchor, and case", () => {
    const patterns = parseLocalExcludePatterns(
      [
        "PRIVATE.md",
        "/local-notes.md",
        "scratch/",
        "/root-only/",
        "tmp/nested/",
        "config/*.secret",
        "secrets/**/*.key",
        "note?.txt"
      ].join("\n")
    );

    const matches = findForbiddenStagedFiles(
      [
        "PRIVATE.md",
        "docs/private.md",
        "local-notes.md",
        "docs/local-notes.md",
        "scratch/temp.ts",
        "packages/app/scratch/temp.ts",
        "scratch",
        "scratchpad/temp.ts",
        "root-only/file.txt",
        "sub/root-only/file.txt",
        "tmp/nested/dump.json",
        "other/tmp/nested/dump.json",
        "config/api.secret",
        "Config/DB.SECRET",
        "config/deep/api.secret",
        "other/config/api.secret",
        "secrets/dev.key",
        "secrets/a/b/prod.key",
        "note1.txt",
        "docs/noteA.txt",
        "note12.txt",
        ".env.local",
        "environment.ts",
        "src/lib/whats-new.ts",
        "CHANGELOG.md",
        "scripts/package-release.cjs"
      ],
      patterns
    );

    assert.deepEqual(matches, [
      "PRIVATE.md",
      "docs/private.md",
      "local-notes.md",
      "scratch/temp.ts",
      "packages/app/scratch/temp.ts",
      "root-only/file.txt",
      "tmp/nested/dump.json",
      "config/api.secret",
      "Config/DB.SECRET",
      "secrets/dev.key",
      "secrets/a/b/prod.key",
      "note1.txt",
      "docs/noteA.txt",
      ".env.local"
    ]);
  });
});
