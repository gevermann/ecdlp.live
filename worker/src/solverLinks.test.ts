import { describe, expect, it } from "vitest";
import { HANDLE_REGEX, isBlockedHandle } from "./curves";
import solverLinksJson from "./solverLinks.json";
import { X_USERNAME_REGEX, getSolverLinks, xProfileUrl } from "./solverLinks";

const ALLOWED_KEYS = new Set(["x"]);

describe("solverLinks.json", () => {
  const entries = Object.entries(solverLinksJson as Record<string, Record<string, unknown>>);

  it("keys every entry by a valid, unblocked solver handle", () => {
    for (const [handle] of entries) {
      expect(HANDLE_REGEX.test(handle), handle).toBe(true);
      expect(isBlockedHandle(handle), handle).toBe(false);
    }
  });

  it("stores only known link fields with valid X usernames", () => {
    for (const [handle, links] of entries) {
      expect(Object.keys(links).length, handle).toBeGreaterThan(0);
      for (const [key, value] of Object.entries(links)) {
        expect(ALLOWED_KEYS.has(key), `${handle}.${key}`).toBe(true);
        expect(typeof value, `${handle}.${key}`).toBe("string");
        expect(X_USERNAME_REGEX.test(value as string), `${handle}.${key}`).toBe(true);
      }
    }
  });

  it("keeps handles in case-insensitive alphabetical order for clean diffs", () => {
    const handles = entries.map(([handle]) => handle);
    const sorted = [...handles].sort((a, b) =>
      a.toLowerCase().localeCompare(b.toLowerCase())
    );
    expect(handles).toEqual(sorted);
  });
});

describe("getSolverLinks", () => {
  it("matches handles exactly", () => {
    expect(getSolverLinks("grittygrease")).toEqual({ x: "grittygrease" });
    expect(getSolverLinks("GrittyGrease")).toBeNull();
    expect(getSolverLinks("nobody_listed")).toBeNull();
  });

  it("ignores inherited object keys", () => {
    expect(getSolverLinks("constructor")).toBeNull();
    expect(getSolverLinks("__proto__")).toBeNull();
  });

  it("builds X profile URLs", () => {
    expect(xProfileUrl("dadstrengthday")).toBe("https://x.com/dadstrengthday");
  });
});
