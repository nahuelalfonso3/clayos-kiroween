import { describe, expect, it } from "vitest";
import { isTimeZoneName, zoneLabel } from "./time-zones";
import { parseAppGenome } from "./validate";
import { fallbackTemplate } from "./fallback";

describe("time zones", () => {
  it("accepts UTC and canonical IANA names", () => {
    expect(isTimeZoneName("UTC")).toBe(true);
    expect(isTimeZoneName("America/Argentina/Buenos_Aires")).toBe(true);
    expect(isTimeZoneName("America/Montevideo")).toBe(true);
  });
  it("rejects lower case, unknown and empty names", () => {
    expect(isTimeZoneName("america/new_york")).toBe(false);
    expect(isTimeZoneName("Mars/Olympus")).toBe(false);
    expect(isTimeZoneName("")).toBe(false);
  });
  it("labels by last segment", () => {
    expect(zoneLabel("America/New_York")).toBe("New York");
  });
});

describe("clock genome rules", () => {
  const withProps = (props: Record<string, unknown>) => {
    const g = fallbackTemplate("clock");
    return { ...g, blocks: [{ ...g.blocks[0]!, props }] };
  };
  it("accepts empty props and a full prop set", () => {
    expect(parseAppGenome(withProps({})).ok).toBe(true);
    expect(
      parseAppGenome(withProps({ zones: ["UTC", "Asia/Tokyo"], labels: ["a", "b"], hour12: true, showSeconds: false })).ok,
    ).toBe(true);
  });
  it.each([
    { zones: ["america/new_york"] },
    { zones: ["Mars/Olympus"] },
    { zones: [] },
    { zones: ["UTC", "UTC", "UTC", "UTC", "UTC"] },
    { zones: ["UTC"], labels: ["a", "b"] },
  ])("rejects %j", (props) => {
    expect(parseAppGenome(withProps(props)).ok).toBe(false);
  });
});
