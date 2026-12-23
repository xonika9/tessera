import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { nextVersion, parseVersion, releaseDay } from "./calver";
import {
  releaseNotes,
  topReleaseVersion,
  validateDevelopmentChangelog,
  validateNewRelease,
} from "./changelog";
import { changedPathsSince, tagExists } from "./git";
import { checkPackage, type PackageInputs } from "./package-metadata";

const EMPTY_UNRELEASED = `# Changelog

## Unreleased

### Highlights

### Install / update

### Compatibility

### Breaking changes
`;

const RELEASE = `
## 26.12.11.1 - 2026-12-11

### Highlights

- First release.

### Install / update

- Load the zip.

### Compatibility

- Chromium 120+.

### Breaking changes

- None.
`;

const CHANGELOG = EMPTY_UNRELEASED + RELEASE;
const WITH_ENTRY = CHANGELOG.replace(
  "### Compatibility\n\n###",
  "### Compatibility\n\n- Fixed a thing.\n\n###",
);

describe("calver", () => {
  it("parses YY.M.D.N without leading zeros", () => {
    expect(parseVersion("26.12.11.1")).toEqual({ year: 2026, month: 12, day: 11, number: 1 });
    for (const bad of [
      "26.01.5.1",
      "26.1.5.0",
      "26.1.5",
      "0.1.0",
      "26.13.1.1",
      "26.2.30.1",
      "v26.1.1.1",
    ]) {
      expect(() => parseVersion(bad), bad).toThrow();
    }
  });

  it("counts releases already tagged on the same day", () => {
    const day = { year: 2026, month: 12, day: 11 };
    expect(nextVersion([], day)).toBe("26.12.11.1");
    expect(nextVersion(["v26.12.11.1", "v26.12.11.2", "v26.12.10.7", "v0.1.0", "other"], day)).toBe(
      "26.12.11.3",
    );
    expect(() => nextVersion(["v26.12.12.1"], day)).toThrow(/after/);
  });

  it("dates releases in Europe/Moscow", () => {
    expect(releaseDay(new Date("2026-12-11T21:30:00Z"))).toEqual({
      year: 2026,
      month: 12,
      day: 12,
    });
    expect(releaseDay(new Date("2026-12-11T20:59:00Z"))).toEqual({
      year: 2026,
      month: 12,
      day: 11,
    });
  });
});

describe("changelog", () => {
  it("extracts notes and checks the heading date", () => {
    expect(topReleaseVersion(CHANGELOG)).toBe("26.12.11.1");
    expect(topReleaseVersion(EMPTY_UNRELEASED)).toBeNull();
    const notes = releaseNotes(CHANGELOG, "26.12.11.1");
    expect(notes).toMatch(/^### Highlights\n\n- First release\./);
    expect(notes).toContain("### Breaking changes\n\n- None.\n");
    expect(() => releaseNotes(CHANGELOG.replace("2026-12-11", "2026-12-10"), "26.12.11.1")).toThrow(
      /date/,
    );
    expect(() => releaseNotes(CHANGELOG, "26.12.11.2")).toThrow(/no heading/);
  });

  it("requires Unreleased to come first", () => {
    expect(() => topReleaseVersion(`# Changelog\n${RELEASE}${EMPTY_UNRELEASED.slice(12)}`)).toThrow(
      /first/,
    );
  });

  it("rejects duplicate release headings and duplicate subsections", () => {
    expect(() => releaseNotes(CHANGELOG + RELEASE, "26.12.11.1")).toThrow(
      /Duplicate changelog release heading '## 26\.12\.11\.1 - 2026-12-11'/,
    );
    const duplicateSubsection = CHANGELOG.replace(
      "### Breaking changes\n\n- None.",
      "### Highlights\n\n- Repeated.\n\n### Breaking changes\n\n- None.",
    );
    expect(() => releaseNotes(duplicateSubsection, "26.12.11.1")).toThrow(
      /Duplicate changelog section '### Highlights'/,
    );
  });

  it("accepts identical subsection headings across different release versions", () => {
    const secondRelease = RELEASE.replace(
      "26.12.11.1 - 2026-12-11",
      "26.12.12.1 - 2026-12-12",
    ).replace("First release.", "Second release.");
    const twoReleases = CHANGELOG.replace(
      "## 26.12.11.1 - 2026-12-11",
      `${secondRelease.trim()}\n\n## 26.12.11.1 - 2026-12-11`,
    );
    expect(topReleaseVersion(twoReleases)).toBe("26.12.12.1");
    expect(releaseNotes(twoReleases, "26.12.12.1")).toContain("Second release.");
    expect(releaseNotes(twoReleases, "26.12.11.1")).toContain("First release.");
  });

  it("requires filled notes and an empty Unreleased before publication", () => {
    expect(() =>
      validateNewRelease(CHANGELOG, releaseNotes(CHANGELOG, "26.12.11.1")),
    ).not.toThrow();
    expect(() => validateNewRelease(WITH_ENTRY, releaseNotes(WITH_ENTRY, "26.12.11.1"))).toThrow(
      /Unreleased section '### Compatibility'/,
    );
    const noHighlights = CHANGELOG.replace("- First release.\n", "");
    expect(() =>
      validateNewRelease(noHighlights, releaseNotes(noHighlights, "26.12.11.1")),
    ).toThrow(/'### Highlights' is empty/);
  });

  it("requires an Unreleased entry for user-facing changes after a release", () => {
    expect(() => validateDevelopmentChangelog(CHANGELOG, ["src/newtab/App.tsx"])).toThrow(
      /src\/newtab/,
    );
    expect(() =>
      validateDevelopmentChangelog(CHANGELOG, ["docs/SPEC.md", "tests/a.spec.ts"]),
    ).not.toThrow();
    expect(() => validateDevelopmentChangelog(WITH_ENTRY, ["public/manifest.json"])).not.toThrow();
    expect(() => validateDevelopmentChangelog(CHANGELOG, ["settings.html"])).toThrow(
      /settings\.html/,
    );
  });

  it("counts notes under an extra Unreleased heading, or none, as entries", () => {
    const extraHeading = CHANGELOG.replace(
      "### Breaking changes\n",
      "### Breaking changes\n\n### Fixed\n\n- Fixed a thing.\n",
    );
    const noHeading = CHANGELOG.replace("## Unreleased\n", "## Unreleased\n\n- Fixed a thing.\n");
    for (const changelog of [extraHeading, noHeading]) {
      expect(() => validateDevelopmentChangelog(changelog, ["src/newtab/App.tsx"])).not.toThrow();
      expect(() => validateNewRelease(changelog, releaseNotes(changelog, "26.12.11.1"))).toThrow(
        /must hold no notes/,
      );
    }
  });
});

describe("package metadata", () => {
  const EXISTING_FILES = new Set([
    "public/icons/icon-16.png",
    "public/icons/icon-32.png",
    "popup.html",
    "newtab.html",
  ]);
  const manifestWithIcon = {
    manifest_version: 3,
    version: "26.12.11.1",
    name: "__MSG_extName__",
    default_locale: "en",
    icons: { "16": "icons/icon-16.png" },
    action: {
      default_popup: "popup.html",
      default_icon: { "16": "icons/icon-16.png" },
    },
    chrome_url_overrides: { newtab: "newtab.html" },
  };
  const inputs = (overrides: Partial<PackageInputs> = {}): PackageInputs => ({
    packageJson: { name: "tessera", version: "26.12.11.1" },
    manifest: manifestWithIcon,
    changelog: CHANGELOG,
    locales: {
      en: { extName: { message: "Tessera" } },
      ru: { extName: { message: "Tessera — визуальные закладки" } },
    },
    fileExists: (path) => EXISTING_FILES.has(path),
    ...overrides,
  });

  it("accepts consistent metadata", () => {
    expect(checkPackage(inputs())).toEqual([]);
  });

  it("rejects duplicate Unreleased, release, and required subsection headings", () => {
    const duplicateUnreleased = checkPackage(
      inputs({ changelog: `${CHANGELOG}\n## Unreleased\n\n### Highlights\n` }),
    );
    expect(duplicateUnreleased.join("\n")).toMatch(/Duplicate changelog heading '## Unreleased'/);
    const duplicateVersion = checkPackage(inputs({ changelog: CHANGELOG + RELEASE }));
    expect(duplicateVersion.join("\n")).toMatch(
      /Duplicate changelog release heading '## 26\.12\.11\.1 - 2026-12-11'/,
    );
    const duplicateSubsection = checkPackage(
      inputs({
        changelog: WITH_ENTRY.replace(
          "### Breaking changes",
          "### Compatibility\n\n- Repeated.\n\n### Breaking changes",
        ),
      }),
    );
    expect(duplicateSubsection.join("\n")).toMatch(
      /Duplicate changelog section '### Compatibility'/,
    );
  });

  it("accepts matching subsections in different release versions", () => {
    const secondRelease = RELEASE.replace("26.12.11.1 - 2026-12-11", "26.12.12.1 - 2026-12-12");
    const twoReleases = CHANGELOG.replace(
      "## 26.12.11.1 - 2026-12-11",
      `${secondRelease.trim()}\n\n## 26.12.11.1 - 2026-12-11`,
    );
    expect(
      checkPackage(
        inputs({
          packageJson: { name: "tessera", version: "26.12.12.1" },
          manifest: {
            manifest_version: 3,
            version: "26.12.12.1",
            name: "__MSG_extName__",
            default_locale: "en",
          },
          changelog: twoReleases,
        }),
      ),
    ).toEqual([]);
  });

  it("reports version drift, bad CalVer, changelog mismatch, and missing messages", () => {
    const errors = checkPackage(
      inputs({
        packageJson: { name: "tessera", version: "26.12.11.2" },
        manifest: {
          manifest_version: 3,
          version: "0.1.0",
          name: "__MSG_extName__",
          default_locale: "en",
        },
        locales: {
          en: { extName: { message: "Tessera" } },
          ru: {},
        },
      }),
    );
    expect(errors.join("\n")).toMatch(/public\/manifest\.json: version "0\.1\.0"/);
    expect(errors.join("\n")).toMatch(/Versions differ/);
    expect(errors.join("\n")).toMatch(
      /Top CHANGELOG\.md release 26\.12\.11\.1 must match package version 26\.12\.11\.2/,
    );
    expect(errors.join("\n")).toMatch(/ru\/messages\.json lacks extName/);
  });

  it("reports missing message fields and non-string or blank messages", () => {
    const cases: [string, unknown][] = [
      ["empty object", {}],
      ["missing message", { description: "no message" }],
      ["numeric message", { message: 42 }],
      ["whitespace-only message", { message: " \n\t " }],
    ];
    for (const [label, entry] of cases) {
      const errors = checkPackage(
        inputs({
          locales: {
            en: { extName: { message: "Tessera" } },
            ru: { extName: entry },
          },
        }),
      );
      expect(errors, label).toContain(
        "public/_locales/ru/messages.json extName.message must be a non-empty string",
      );
    }
  });

  it("reports missing manifest icon and HTML files", () => {
    const errors = checkPackage(
      inputs({
        manifest: {
          ...manifestWithIcon,
          icons: { "16": "icons/missing-16.png" },
          action: {
            default_popup: "missing-popup.html",
            default_icon: { "32": "icons/missing-32.png" },
          },
          chrome_url_overrides: { newtab: "missing-newtab.html" },
        },
      }),
    );
    expect(errors).toContain(
      "public/manifest.json references missing icon public/icons/missing-16.png",
    );
    expect(errors).toContain(
      "public/manifest.json references missing icon public/icons/missing-32.png",
    );
    expect(errors).toContain(
      "public/manifest.json references missing HTML entry missing-popup.html",
    );
    expect(errors).toContain(
      "public/manifest.json references missing HTML entry missing-newtab.html",
    );
  });
});

describe("git helpers", () => {
  it("reports both sides of a move and untracked files since a tag", () => {
    const root = mkdtempSync(join(tmpdir(), "tessera-release-"));
    try {
      const git = (...args: string[]) => execFileSync("git", args, { cwd: root, stdio: "pipe" });
      git("init", "-q");
      git("config", "user.name", "Test");
      git("config", "user.email", "test@users.noreply.github.com");
      mkdirSync(join(root, "src"));
      writeFileSync(join(root, "src/a.ts"), "a\n");
      git("add", ".");
      git("commit", "-qm", "initial");
      git("tag", "v26.12.11.1");
      expect(tagExists("v26.12.11.1", root)).toBe(true);
      expect(tagExists("v26.12.11.2", root)).toBe(false);

      renameSync(join(root, "src/a.ts"), join(root, "src/b.ts"));
      git("add", "-A");
      writeFileSync(join(root, "notes.txt"), "x\n");
      expect(changedPathsSince("v26.12.11.1", root)).toEqual(["notes.txt", "src/a.ts", "src/b.ts"]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
