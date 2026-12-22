export const WEEKDAYS = [
  "mon",
  "tue",
  "wed",
  "thu",
  "fri",
  "sat",
  "sun",
] as const;

export type Weekday = (typeof WEEKDAYS)[number];

export type WorkingHoursWindowLike = {
  days: readonly Weekday[];
  start: string;
  end: string;
};

export const MIN_DURATION_SECONDS = 1;
export const MAX_DURATION_SECONDS = 604_800; // 7d

const DURATION_FULL_REGEX = /^(\d+[smhd])+$/;
const DURATION_TOKEN_REGEX = /(\d+)([smhd])/g;
const CLOCK_TIME_REGEX = /^([01]\d|2[0-3]):([0-5]\d)$/;

const UNIT_SECONDS: Record<"s" | "m" | "h" | "d", number> = {
  s: 1,
  m: 60,
  h: 3600,
  d: 86_400,
};

const WEEKDAY_FROM_SHORT: Record<string, { day: Weekday; index: number }> = {
  Mon: { day: "mon", index: 0 },
  Tue: { day: "tue", index: 1 },
  Wed: { day: "wed", index: 2 },
  Thu: { day: "thu", index: 3 },
  Fri: { day: "fri", index: 4 },
  Sat: { day: "sat", index: 5 },
  Sun: { day: "sun", index: 6 },
};

// Date.getUTCDay() maps 0 = Sun, 1 = Mon, ... 6 = Sat.
const WEEKDAY_FROM_UTC_DAY: readonly Weekday[] = [
  "sun",
  "mon",
  "tue",
  "wed",
  "thu",
  "fri",
  "sat",
];

const formatterCache = new Map<string, Intl.DateTimeFormat>();

function getFormatter(timeZone: string): Intl.DateTimeFormat {
  let formatter = formatterCache.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    });
    formatterCache.set(timeZone, formatter);
  }
  return formatter;
}

export function isValidTimeZone(tz: string): boolean {
  if (!tz || typeof tz !== "string") return false;
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/**
 * Parses a duration string matching `/^(\d+[smhd])+$/` summing to `1..604800`
 * seconds (`"1s"` to `"7d"`). Checks `Number.isSafeInteger` and exits early
 * once the running total exceeds `604800` so huge inputs fail cleanly.
 */
export function tryParseDurationSeconds(input: string): number | null {
  if (!DURATION_FULL_REGEX.test(input)) return null;
  let total = 0;
  DURATION_TOKEN_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null = DURATION_TOKEN_REGEX.exec(input);
  while (match !== null) {
    const rawAmount = match[1];
    const rawUnit = match[2] as "s" | "m" | "h" | "d";
    const amount = Number(rawAmount);
    if (!Number.isSafeInteger(amount)) return null;
    const unit = UNIT_SECONDS[rawUnit];
    if (amount > Math.floor((MAX_DURATION_SECONDS - total) / unit)) return null;
    total += amount * unit;
    if (total > MAX_DURATION_SECONDS) return null;
    match = DURATION_TOKEN_REGEX.exec(input);
  }
  if (total < MIN_DURATION_SECONDS || total > MAX_DURATION_SECONDS) return null;
  return total;
}

export function parseDurationSeconds(input: string): number {
  const seconds = tryParseDurationSeconds(input);
  if (seconds === null) {
    throw new RangeError(
      `Invalid duration "${input}": expected /^(\\d+[smhd])+$/ between 1s and 7d`,
    );
  }
  return seconds;
}

export function formatDurationSeconds(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return "0s";
  let remaining = Math.floor(seconds);
  const parts: string[] = [];
  for (const [unit, size] of [
    ["d", 86_400],
    ["h", 3600],
    ["m", 60],
    ["s", 1],
  ] as const) {
    if (remaining >= size) {
      const value = Math.floor(remaining / size);
      remaining %= size;
      parts.push(`${value}${unit}`);
    }
  }
  return parts.join("") || "0s";
}

export function isValidClockTime(hhmm: string): boolean {
  return CLOCK_TIME_REGEX.test(hhmm);
}

export function parseClockMinutes(hhmm: string): number {
  const match = CLOCK_TIME_REGEX.exec(hhmm);
  if (!match) {
    throw new RangeError(
      `Invalid clock time "${hhmm}": expected 24h HH:MM (00:00..23:59)`,
    );
  }
  return Number(match[1]) * 60 + Number(match[2]);
}

export type LocalWallClock = {
  year: number;
  month: number;
  day: number;
  weekday: Weekday;
  weekdayIndex: number;
  hour: number;
  minute: number;
  second: number;
  minutesOfDay: number;
};

export function getLocalWallClock(
  date: Date,
  timeZone: string,
): LocalWallClock {
  const parts = getFormatter(timeZone).formatToParts(date);
  let year = 0;
  let month = 0;
  let day = 0;
  let hour = 0;
  let minute = 0;
  let second = 0;
  let weekdayShort = "Mon";

  for (const part of parts) {
    switch (part.type) {
      case "year":
        year = Number(part.value);
        break;
      case "month":
        month = Number(part.value);
        break;
      case "day":
        day = Number(part.value);
        break;
      case "weekday":
        weekdayShort = part.value;
        break;
      case "hour":
        hour = Number(part.value) % 24;
        break;
      case "minute":
        minute = Number(part.value);
        break;
      case "second":
        second = Number(part.value);
        break;
      default:
        break;
    }
  }

  const weekdayInfo = WEEKDAY_FROM_SHORT[weekdayShort] ?? {
    day: "mon" as const,
    index: 0,
  };

  return {
    year,
    month,
    day,
    weekday: weekdayInfo.day,
    weekdayIndex: weekdayInfo.index,
    hour,
    minute,
    second,
    minutesOfDay: hour * 60 + minute,
  };
}

function getTimeZoneOffsetMs(utcMs: number, timeZone: string): number {
  const p = getLocalWallClock(new Date(utcMs), timeZone);
  const localAsUtcMs = Date.UTC(
    p.year,
    p.month - 1,
    p.day,
    p.hour,
    p.minute,
    p.second,
  );
  // Truncate sub-second ms so offset stays exact to the second.
  return localAsUtcMs - Math.floor(utcMs / 1000) * 1000;
}

/**
 * Checks whether `now` falls inside any working-hours window in `timeZone`.
 * Overnight windows (`start > end`) compute `prevWeekday` via cyclic local
 * weekday math `(weekdayIndex + 6) % 7` rather than subtracting 86_400_000 ms,
 * avoiding off-by-one weekday bugs on 23-hour DST spring-forward days.
 */
export function isInWorkingHours(
  now: Date,
  windows: readonly WorkingHoursWindowLike[],
  timeZone: string,
): boolean {
  const local = getLocalWallClock(now, timeZone);
  const prevWeekday = WEEKDAYS[(local.weekdayIndex + 6) % 7] ?? "sun";
  const mins = local.minutesOfDay;

  for (const window of windows) {
    const startMins = parseClockMinutes(window.start);
    const endMins = parseClockMinutes(window.end);
    if (startMins === endMins) continue;

    if (startMins < endMins) {
      if (
        window.days.includes(local.weekday) &&
        mins >= startMins &&
        mins < endMins
      ) {
        return true;
      }
    } else {
      // Overnight window (e.g. 22:00 -> 06:00).
      if (
        (window.days.includes(local.weekday) && mins >= startMins) ||
        (window.days.includes(prevWeekday) && mins < endMins)
      ) {
        return true;
      }
    }
  }
  return false;
}

function localWallClockKey(p: LocalWallClock): number {
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
}

/**
 * Resolves a local civil date-time `(year, month, day, hour, minute, 0)` in
 * `timeZone` to a UTC `Date`:
 * - Exact single match: returns it.
 * - Fall-back ambiguous fold (2 matches): returns the earlier occurrence.
 * - Spring-forward nonexistent gap (0 matches): returns the first valid instant
 *   at or after the gap (exact second where local time crosses target).
 */
function resolveLocalDateTime(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  timeZone: string,
): Date {
  const targetAsUtcMs = Date.UTC(year, month - 1, day, hour, minute, 0);
  const candidateOffsets = new Set<number>([
    getTimeZoneOffsetMs(targetAsUtcMs - 24 * 3_600_000, timeZone),
    getTimeZoneOffsetMs(targetAsUtcMs - 6 * 3_600_000, timeZone),
    getTimeZoneOffsetMs(targetAsUtcMs, timeZone),
    getTimeZoneOffsetMs(targetAsUtcMs + 6 * 3_600_000, timeZone),
    getTimeZoneOffsetMs(targetAsUtcMs + 24 * 3_600_000, timeZone),
  ]);

  let earliestExact: number | null = null;
  for (const offset of candidateOffsets) {
    const utcMs = targetAsUtcMs - offset;
    const p = getLocalWallClock(new Date(utcMs), timeZone);
    if (
      p.year === year &&
      p.month === month &&
      p.day === day &&
      p.hour === hour &&
      p.minute === minute &&
      p.second === 0
    ) {
      if (earliestExact === null || utcMs < earliestExact) {
        earliestExact = utcMs;
      }
    }
  }
  if (earliestExact !== null) {
    return new Date(earliestExact);
  }

  // Spring-forward gap: binary search on whole seconds between the earliest
  // and latest offset bounds for the first instant whose local clock >= target.
  const offsetValues = [...candidateOffsets];
  let lo = targetAsUtcMs - Math.max(...offsetValues) - 60_000;
  let hi = targetAsUtcMs - Math.min(...offsetValues) + 60_000;
  lo = Math.floor(lo / 1000) * 1000;
  hi = Math.ceil(hi / 1000) * 1000;

  while (lo < hi) {
    const mid = lo + Math.floor((hi - lo) / 2000) * 1000;
    const midKey = localWallClockKey(
      getLocalWallClock(new Date(mid), timeZone),
    );
    if (midKey >= targetAsUtcMs) {
      hi = mid;
    } else {
      lo = mid + 1000;
    }
  }
  return new Date(lo);
}

/**
 * Returns the earliest instant strictly after `now` when any working-hours
 * window opens (and is active per `isInWorkingHours`).
 */
export function getNextWorkingHoursStart(
  now: Date,
  windows: readonly WorkingHoursWindowLike[],
  timeZone: string,
): Date {
  const nowLocal = getLocalWallClock(now, timeZone);
  const nowMs = now.getTime();
  let bestMs: number | null = null;

  for (let dayOffset = 0; dayOffset <= 8; dayOffset += 1) {
    const civil = new Date(
      Date.UTC(nowLocal.year, nowLocal.month - 1, nowLocal.day + dayOffset),
    );
    const year = civil.getUTCFullYear();
    const month = civil.getUTCMonth() + 1;
    const day = civil.getUTCDate();
    const weekday = WEEKDAY_FROM_UTC_DAY[civil.getUTCDay()];
    if (!weekday) continue;

    for (const window of windows) {
      if (window.start === window.end) continue;
      if (!window.days.includes(weekday)) continue;
      const startMins = parseClockMinutes(window.start);
      const startHour = Math.floor(startMins / 60);
      const startMinute = startMins % 60;
      const candidate = resolveLocalDateTime(
        year,
        month,
        day,
        startHour,
        startMinute,
        timeZone,
      );
      const candMs = candidate.getTime();
      if (candMs <= nowMs) continue;
      if (!isInWorkingHours(candidate, windows, timeZone)) continue;
      if (bestMs === null || candMs < bestMs) {
        bestMs = candMs;
      }
    }

    if (bestMs !== null) {
      return new Date(bestMs);
    }
  }

  throw new Error(
    `No upcoming working-hours window found within 8 days in timezone "${timeZone}"`,
  );
}

/**
 * Computes how many seconds to wait until the next working-hours window starts,
 * capped at `maxWaitSeconds`. Returns `null` when `now` is already in-window.
 * Uses `Math.ceil` so sub-second remainders never wake 1 s early before a
 * subsequent `working_hours` condition check.
 */
export function computeWaitUntilSeconds(
  now: Date,
  windows: readonly WorkingHoursWindowLike[],
  timeZone: string,
  maxWaitSeconds: number,
): number | null {
  if (isInWorkingHours(now, windows, timeZone)) return null;
  const nextStart = getNextWorkingHoursStart(now, windows, timeZone);
  const diffSeconds = Math.ceil((nextStart.getTime() - now.getTime()) / 1000);
  return Math.max(1, Math.min(diffSeconds, maxWaitSeconds));
}
