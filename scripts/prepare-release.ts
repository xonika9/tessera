/**
 * Validate release metadata and extract notes for the current version.
 *
 *   bun scripts/prepare-release.ts --check
 *   bun scripts/prepare-release.ts --notes-out notes.md [--github-output "$GITHUB_OUTPUT"]
 *   bun scripts/prepare-release.ts --next-version
 */

import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { compareVersions, nextVersion, parseVersion } from "./release/calver";
import {
  ReleaseError,
  releaseNotes,
  validateDevelopmentChangelog,
  validateNewRelease,
} from "./release/changelog";
import { changedPathsSince, listVersionTags, tagExists } from "./release/git";

const ROOT = resolve(import.meta.dirname, "..");

function previousReleaseTag(current: string): string | null {
  const tags = listVersionTags(ROOT)
    .filter((tag) => tag !== current)
    .flatMap((tag) => {
      try {
        return [{ tag, version: parseVersion(tag.slice(1)) }];
      } catch {
        return [];
      }
    })
    .sort((a, b) => compareVersions(b.version, a.version));
  return tags[0]?.tag ?? null;
}

function main(): void {
  const { values } = parseArgs({
    options: {
      check: { type: "boolean", default: false },
      "next-version": { type: "boolean", default: false },
      "notes-out": { type: "string" },
      "github-output": { type: "string" },
    },
  });

  if (values["next-version"]) {
    console.log(nextVersion(listVersionTags(ROOT)));
    return;
  }
  if (!values.check && !values["notes-out"]) {
    throw new ReleaseError("--notes-out is required unless --check is used");
  }

  const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { version: string };
  const manifest = JSON.parse(readFileSync(join(ROOT, "public/manifest.json"), "utf8")) as {
    version: string;
  };
  const version = pkg.version;
  parseVersion(version);
  if (manifest.version !== version) {
    throw new ReleaseError(
      `Versions differ: package.json=${version}, public/manifest.json=${manifest.version}`,
    );
  }

  const tag = `v${version}`;
  const changelog = readFileSync(join(ROOT, "CHANGELOG.md"), "utf8");
  const notes = releaseNotes(changelog, version);

  if (tagExists(tag, ROOT)) {
    validateDevelopmentChangelog(changelog, changedPathsSince(tag, ROOT));
  } else {
    validateNewRelease(changelog, notes);
    const previous = previousReleaseTag(tag);
    if (previous) {
      if (compareVersions(parseVersion(version), parseVersion(previous.slice(1))) <= 0) {
        throw new ReleaseError(`New release ${tag} must be newer than ${previous}`);
      }
      console.log(`AUDIT: reconcile release notes with every change since ${previous}:`);
      for (const path of changedPathsSince(previous, ROOT)) console.log(`- ${path}`);
    }
  }

  if (values["notes-out"]) writeFileSync(values["notes-out"], notes, "utf8");
  if (values["github-output"])
    appendFileSync(values["github-output"], `version=${version}\ntag=${tag}\n`, "utf8");
  console.log(`PASS: release metadata for ${tag}`);
}

try {
  main();
} catch (error) {
  console.error(`FAIL: ${(error as Error).message}`);
  process.exit(1);
}
