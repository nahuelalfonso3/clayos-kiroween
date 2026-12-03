import { describe, expect, it } from "vitest";
import { decodePairFragment, encodePairFragment } from "./pair-link";

const ROOM = "Ab3_-Zq9Ab3_-Zq9Ab3_-Z";
const KEY = "Zq9_-Ab3Zq9_-Ab3Zq9_-Ab3Zq9_-Ab3Zq9_-Ab3Zq9";

describe("pair link", () => {
  it("has the right test fixtures", () => {
    expect(ROOM).toHaveLength(22);
    expect(KEY).toHaveLength(43);
  });

  it("round trips, with or without a leading #", () => {
    const fragment = encodePairFragment(ROOM, KEY);
    expect(fragment).toBe(`pair=${ROOM}.${KEY}`);
    expect(decodePairFragment(fragment)).toEqual({ roomId: ROOM, key: KEY });
    expect(decodePairFragment(`#${fragment}`)).toEqual({ roomId: ROOM, key: KEY });
  });

  it("returns null for wrong lengths", () => {
    expect(decodePairFragment(`pair=${ROOM.slice(1)}.${KEY}`)).toBeNull();
    expect(decodePairFragment(`pair=${ROOM}A.${KEY}`)).toBeNull();
    expect(decodePairFragment(`pair=${ROOM}.${KEY.slice(1)}`)).toBeNull();
    expect(decodePairFragment(`pair=${ROOM}.${KEY}A`)).toBeNull();
  });

  it("returns null for characters outside the base64url alphabet", () => {
    expect(decodePairFragment(`pair=${ROOM.slice(1)}+.${KEY}`)).toBeNull();
    expect(decodePairFragment(`pair=${ROOM}.${KEY.slice(1)}/`)).toBeNull();
    expect(decodePairFragment(`pair=${ROOM}.${KEY.slice(1)}=`)).toBeNull();
  });

  it("returns null for other prefixes, missing or extra separators", () => {
    expect(decodePairFragment("")).toBeNull();
    expect(decodePairFragment("#")).toBeNull();
    expect(decodePairFragment(`join=${ROOM}.${KEY}`)).toBeNull();
    expect(decodePairFragment(`${ROOM}.${KEY}`)).toBeNull();
    expect(decodePairFragment(`Pair=${ROOM}.${KEY}`)).toBeNull();
    expect(decodePairFragment(`pair=${ROOM}${KEY}`)).toBeNull();
    expect(decodePairFragment(`pair=${ROOM}.${KEY}.x`)).toBeNull();
    expect(decodePairFragment(`##pair=${ROOM}.${KEY}`)).toBeNull();
  });
});
