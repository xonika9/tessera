import { execFileSync, spawnSync } from "node:child_process";

export function tagExists(tag: string, cwd: string): boolean {
  return (
    spawnSync("git", ["show-ref", "--verify", "--quiet", `refs/tags/${tag}`], { cwd }).status === 0
  );
}

export function listVersionTags(cwd: string): string[] {
  return execFileSync("git", ["tag", "--list", "v[0-9]*"], { cwd, encoding: "utf8" })
    .split("\n")
    .filter(Boolean);
}

/** Tracked changes since `ref` (both sides of renames) plus untracked files. */
export function changedPathsSince(ref: string, cwd: string): string[] {
  const split = (output: string) => output.split("\0").filter(Boolean);
  const changed = split(
    execFileSync("git", ["diff", "--no-renames", "--name-only", "-z", ref, "--"], {
      cwd,
      encoding: "utf8",
    }),
  );
  const untracked = split(
    execFileSync("git", ["ls-files", "-z", "--others", "--exclude-standard"], {
      cwd,
      encoding: "utf8",
    }),
  );
  return [...new Set([...changed, ...untracked])].sort();
}
