/** Calendar release versions: `YY.M.D.N`, dated in Europe/Moscow. */

const CALVER = /^(\d{2})\.([1-9]\d?)\.([1-9]\d?)\.([1-9]\d*)$/;
const RELEASE_TIME_ZONE = "Europe/Moscow";

export interface CalendarDay {
  year: number;
  month: number;
  day: number;
}

export interface ParsedVersion extends CalendarDay {
  number: number;
}

export function parseVersion(version: string): ParsedVersion {
  const match = CALVER.exec(version);
  if (!match) {
    throw new Error(
      `version ${JSON.stringify(version)} must use YY.M.D.N without leading zeros and a positive daily release number`,
    );
  }
  const [year, month, day, number] = match.slice(1).map(Number) as [number, number, number, number];
  const fullYear = 2000 + year;
  const probe = new Date(Date.UTC(fullYear, month - 1, day));
  if (probe.getUTCMonth() !== month - 1 || probe.getUTCDate() !== day) {
    throw new Error(`version ${version} names a date that does not exist`);
  }
  return { year: fullYear, month, day, number };
}

/** Version of a `v…` release tag, or `null` for tags outside the CalVer scheme. */
export function parseReleaseTag(tag: string): ParsedVersion | null {
  if (!tag.startsWith("v")) return null;
  try {
    return parseVersion(tag.slice(1));
  } catch {
    return null;
  }
}

export function isoDate(day: CalendarDay): string {
  return `${day.year}-${String(day.month).padStart(2, "0")}-${String(day.day).padStart(2, "0")}`;
}

export function compareVersions(a: ParsedVersion, b: ParsedVersion): number {
  return a.year - b.year || a.month - b.month || a.day - b.day || a.number - b.number;
}

export function releaseDay(now: Date = new Date()): CalendarDay {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: RELEASE_TIME_ZONE,
    year: "numeric",
    month: "numeric",
    day: "numeric",
  }).formatToParts(now);
  const part = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return { year: part("year"), month: part("month"), day: part("day") };
}

/** Next `YY.M.D.N` for `day`, counting releases already tagged on that day. */
export function nextVersion(tags: readonly string[], day: CalendarDay = releaseDay()): string {
  if (day.year < 2000 || day.year > 2099) {
    throw new Error("two-digit release years cover 2000 through 2099");
  }
  let last = 0;
  for (const tag of tags) {
    const released = parseReleaseTag(tag);
    if (!released) continue;
    const order = compareVersions({ ...released, number: 0 }, { ...day, number: 0 });
    if (order > 0) throw new Error(`release tag ${tag} is dated after the proposed release day`);
    if (order === 0) last = Math.max(last, released.number);
  }
  return `${String(day.year % 100).padStart(2, "0")}.${day.month}.${day.day}.${last + 1}`;
}
