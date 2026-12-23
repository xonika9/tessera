/** CHANGELOG.md parsing in the `## Unreleased` + `## YY.M.D.N - YYYY-MM-DD` format. */

import { isoDate, parseVersion } from "./calver";

export const REQUIRED_SECTIONS = [
  "Highlights",
  "Install / update",
  "Compatibility",
  "Breaking changes",
] as const;

/** Paths whose changes ship to users and therefore need an `Unreleased` entry. */
const RELEASE_RELEVANT_PREFIXES = ["src/", "public/", "scripts/release/", ".github/workflows/"];
/** Root-level pages (`newtab.html`, `popup.html`, `settings.html`, …) are Vite entry points. */
const RELEASE_RELEVANT_PAGE = /^[^/]+\.html$/;
const RELEASE_RELEVANT_FILES = new Set([
  "vite.config.ts",
  "package.json",
  "bun.lock",
  "README.md",
  "README.ru.md",
  "scripts/check-package.ts",
  "scripts/prepare-release.ts",
]);

const RELEASE_HEADING = /^(\S+) - \d{4}-\d{2}-\d{2}$/;

export class ReleaseError extends Error {}

function level2Sections(changelog: string): { heading: string; body: string }[] {
  const matches = [...changelog.matchAll(/^## (.+?)\s*$/gm)];
  return matches.map((match, i) => {
    const start = (match.index ?? 0) + match[0].length;
    const end = matches[i + 1]?.index ?? changelog.length;
    return { heading: match[1] ?? "", body: changelog.slice(start, end) };
  });
}

function assertUniqueSubsections(markdown: string): void {
  const seen = new Set<string>();
  for (const match of markdown.matchAll(/^### (.+?)\s*$/gm)) {
    const heading = match[1] ?? "";
    if (seen.has(heading)) {
      throw new ReleaseError(`Duplicate changelog section '### ${heading}'`);
    }
    seen.add(heading);
  }
}

export function sectionBody(markdown: string, heading: string): string {
  const escaped = heading.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
  const [match, duplicate] = [...markdown.matchAll(new RegExp(`^### ${escaped}\\s*$`, "gm"))];
  if (!match) throw new ReleaseError(`Missing changelog section '### ${heading}'`);
  if (duplicate) throw new ReleaseError(`Duplicate changelog section '### ${heading}'`);
  const start = match.index + match[0].length;
  const rest = markdown.slice(start);
  const next = /^#{2,3} /m.exec(rest);
  return rest.slice(0, next ? next.index : rest.length).trim();
}

export function unreleasedSection(changelog: string): string {
  const [section, duplicate] = level2Sections(changelog).filter((s) => s.heading === "Unreleased");
  if (!section) throw new ReleaseError("CHANGELOG.md has no '## Unreleased' section");
  if (duplicate) throw new ReleaseError("Duplicate changelog heading '## Unreleased'");
  return section.body;
}

function hasUnreleasedEntries(changelog: string): boolean {
  const unreleased = unreleasedSection(changelog);
  // Throws when a required heading is missing or duplicated.
  for (const heading of REQUIRED_SECTIONS) sectionBody(unreleased, heading);
  const required = new Set(REQUIRED_SECTIONS.map((heading) => `### ${heading}`));
  // Anything besides the empty template counts, including notes under other headings.
  return unreleased.split("\n").some((line) => line.trim() !== "" && !required.has(line.trimEnd()));
}

/** The newest released version: the first `## ` heading after `## Unreleased`. */
export function topReleaseVersion(changelog: string): string | null {
  const sections = level2Sections(changelog);
  if (sections[0]?.heading !== "Unreleased") {
    throw new ReleaseError("'## Unreleased' must be the first '## ' section of CHANGELOG.md");
  }
  const top = sections[1];
  if (!top) return null;
  const match = RELEASE_HEADING.exec(top.heading);
  if (!match) {
    throw new ReleaseError(
      `Release heading '## ${top.heading}' must be '## YY.M.D.N - YYYY-MM-DD'`,
    );
  }
  const versions = new Set<string>();
  for (const section of sections.slice(1)) {
    const release = RELEASE_HEADING.exec(section.heading);
    if (!release) continue;
    const version = release[1] ?? "";
    if (versions.has(version)) {
      throw new ReleaseError(`Duplicate changelog release heading '## ${section.heading}'`);
    }
    versions.add(version);
  }
  return match[1] ?? null;
}

/** Release notes for `version`; its heading date must match the version date. */
export function releaseNotes(changelog: string, version: string): string {
  const [section, duplicate] = level2Sections(changelog).filter((s) =>
    s.heading.startsWith(`${version} - `),
  );
  if (!section) {
    throw new ReleaseError(`CHANGELOG.md has no heading '## ${version} - YYYY-MM-DD'`);
  }
  if (duplicate) {
    throw new ReleaseError(`Duplicate changelog release heading '## ${duplicate.heading}'`);
  }
  const date = section.heading.slice(version.length + 3);
  if (date !== isoDate(parseVersion(version))) {
    throw new ReleaseError(
      `Changelog date ${date} must match the calendar release version ${version}`,
    );
  }
  const notes = section.body.trim();
  if (!notes) throw new ReleaseError(`CHANGELOG.md section ${version} has no release notes`);
  assertUniqueSubsections(section.body);
  return `${notes}\n`;
}

/** A version about to be published: every notes section filled, `Unreleased` emptied. */
export function validateNewRelease(changelog: string, notes: string): void {
  for (const heading of REQUIRED_SECTIONS) {
    if (!sectionBody(notes, heading)) {
      throw new ReleaseError(`Release section '### ${heading}' is empty`);
    }
  }
  const unreleased = unreleasedSection(changelog);
  for (const heading of REQUIRED_SECTIONS) {
    if (sectionBody(unreleased, heading)) {
      throw new ReleaseError(
        `Unreleased section '### ${heading}' must be empty before publication`,
      );
    }
  }
  if (hasUnreleasedEntries(changelog)) {
    throw new ReleaseError("'## Unreleased' must hold no notes before publication");
  }
}

function isReleaseRelevant(path: string): boolean {
  return (
    RELEASE_RELEVANT_FILES.has(path) ||
    RELEASE_RELEVANT_PAGE.test(path) ||
    RELEASE_RELEVANT_PREFIXES.some((p) => path.startsWith(p))
  );
}

/** An already-released version: user-facing changes since its tag need an `Unreleased` entry. */
export function validateDevelopmentChangelog(
  changelog: string,
  changedPaths: readonly string[],
): void {
  const relevant = changedPaths.filter(isReleaseRelevant).sort();
  if (relevant.length > 0 && !hasUnreleasedEntries(changelog)) {
    throw new ReleaseError(
      "Release-relevant files changed since the current version tag, but CHANGELOG.md Unreleased is empty:\n" +
        `${relevant.map((p) => `- ${p}`).join("\n")}\n` +
        "Add a user-facing outcome to Unreleased in the same change.",
    );
  }
}
