// Pure time formatting for the Clock_Piece. No DOM, no React, no clock reads:
// the caller passes the instant (from the injected Clock).

export interface ClockFaceOptions {
  locale: string;
  hour12: boolean;
  showSeconds: boolean;
}

export interface ClockFace {
  /** The time as the locale writes it, e.g. "3:07 PM" or "15:07:09". */
  text: string;
  /** 0 to 23 in the zone. */
  hour: number;
  /** 0 to 59 in the zone. */
  minute: number;
  /** 0 to 59 in the zone (always read, shown only with showSeconds). */
  second: number;
}

/** The device's own IANA zone, used when a clock block has no zones. */
export function deviceZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
}

function toMs(instant: Date | number): number {
  return instant instanceof Date ? instant.getTime() : instant;
}

/**
 * The time at `instant` in `zone` (the device zone when `zone` is undefined).
 * Numbers come from an h23 format with `hour % 24`, because some engines print
 * "24" at midnight.
 */
export function clockFace(
  instant: Date | number,
  zone: string | undefined,
  { locale, hour12, showSeconds }: ClockFaceOptions,
): ClockFace {
  const timeZone = zone ?? deviceZone();
  const date = new Date(toMs(instant));

  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(date);
  const read = (type: Intl.DateTimeFormatPartTypes): number => {
    const value = parts.find((p) => p.type === type)?.value ?? "0";
    return Number.parseInt(value, 10) || 0;
  };

  const text = new Intl.DateTimeFormat(locale, {
    timeZone,
    hour: "numeric",
    minute: "2-digit",
    ...(showSeconds ? { second: "2-digit" as const } : {}),
    hour12,
  }).format(date);

  return { text, hour: read("hour") % 24, minute: read("minute"), second: read("second") };
}

/**
 * Milliseconds from `instant` to the next second (showSeconds) or minute
 * boundary. Always between 1 and 1000 (or 60000), never 0, so a timer
 * scheduled on a boundary moves on to the next one.
 */
export function nextTickDelay(instant: Date | number, showSeconds: boolean): number {
  const step = showSeconds ? 1000 : 60_000;
  const ms = toMs(instant);
  return step - (((ms % step) + step) % step);
}
