import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { HANDLE_REGEX, isBlockedHandle } from "./curves";
import {
  SOLVER_LINKS,
  X_USERNAME_REGEX,
  linksForProfile,
  lookupSolverLinks,
  xProfileUrl,
  type SolverLinkRegistry,
} from "./solverLinks";

const ALLOWED_KEYS = new Set(["x"]);
/** Keys that object literals or prototype lookups treat specially. */
const RESERVED_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const REGISTRY_PATH = path.resolve(__dirname, "solverLinks.json");
/** One entry per line: two-space indent, quoted handle, inline object, optional comma. */
const ENTRY_LINE = /^ {2}"([^"]+)": \{[^{}]*\},?$/;

/**
 * Reads top-level handles in source order from one-entry-per-line JSON text. `JSON.parse`
 * and `Object.keys` move integer-like keys such as `2` and `10` to the front, so ordering
 * is checked on the file text.
 */
function sourceOrderKeys(text: string): string[] {
  return text
    .split("\n")
    .map((line) => ENTRY_LINE.exec(line)?.[1])
    .filter((key): key is string => key !== undefined);
}

/**
 * Locale-independent order: case-folded ASCII code points, then exact code points as a
 * tie-breaker, so `Alice` sorts before `alice` and `0foo` before `_foo` on every machine.
 */
function compareHandles(a: string, b: string): number {
  const al = a.toLowerCase();
  const bl = b.toLowerCase();
  if (al !== bl) return al < bl ? -1 : 1;
  return a < b ? -1 : a > b ? 1 : 0;
}

describe("solverLinks.json (live registry, parsed from the raw file)", () => {
  const text = fs.readFileSync(REGISTRY_PATH, "utf8");
  // Parse independently of Vite's JSON-to-ESM transform, so a "__proto__" key shows up as
  // an own property here instead of silently changing the bundled object's prototype.
  const raw = JSON.parse(text) as Record<string, unknown>;
  const entries = Object.entries(raw);

  it("keys every entry by a valid, unblocked, non-reserved solver handle", () => {
    for (const [handle] of entries) {
      expect(HANDLE_REGEX.test(handle), handle).toBe(true);
      expect(isBlockedHandle(handle), handle).toBe(false);
      expect(RESERVED_KEYS.has(handle), handle).toBe(false);
    }
  });

  it("stores only known link fields with valid X usernames", () => {
    for (const [handle, links] of entries) {
      expect(typeof links === "object" && links !== null && !Array.isArray(links), handle).toBe(true);
      const fields = Object.entries(links as Record<string, unknown>);
      expect(fields.length, handle).toBeGreaterThan(0);
      for (const [key, value] of fields) {
        expect(ALLOWED_KEYS.has(key), `${handle}.${key}`).toBe(true);
        expect(typeof value, `${handle}.${key}`).toBe("string");
        expect(X_USERNAME_REGEX.test(value as string), `${handle}.${key}`).toBe(true);
        expect(isBlockedHandle(value as string), `${handle}.${key}`).toBe(false);
      }
    }
  });

  it("writes exactly one canonical entry per line", () => {
    const body = text.trim().split("\n").slice(1, -1);
    expect(text.trim().startsWith("{")).toBe(true);
    expect(text.trim().endsWith("}")).toBe(true);
    expect(body).toHaveLength(entries.length);
    for (let i = 0; i < body.length; i++) {
      const line = body[i];
      expect(ENTRY_LINE.test(line), line).toBe(true);
      const handle = ENTRY_LINE.exec(line)![1];
      const entry = raw[handle] as { x: string };
      const comma = i < body.length - 1 ? "," : "";
      expect(line, handle).toBe(`  ${JSON.stringify(handle)}: { "x": ${JSON.stringify(entry.x)} }${comma}`);
    }
  });

  it("lists handles in case-insensitive ASCII order", () => {
    const keys = sourceOrderKeys(text);
    expect(keys).toHaveLength(entries.length);
    expect(keys).toEqual([...keys].sort(compareHandles));
  });

  it("matches the bundled registry", () => {
    expect(Object.keys(SOLVER_LINKS).sort()).toEqual(Object.keys(raw).sort());
    for (const handle of Object.keys(raw)) {
      expect(lookupSolverLinks(SOLVER_LINKS, handle), handle).toEqual(raw[handle]);
    }
  });
});

describe("registry text helpers", () => {
  it("keeps integer-like handles in file order", () => {
    const text = '{\n  "10": { "x": "a" },\n  "2": { "x": "b" }\n}\n';
    expect(sourceOrderKeys(text)).toEqual(["10", "2"]);
    expect(Object.keys(JSON.parse(text))).toEqual(["2", "10"]);
  });

  it("orders handles the same way regardless of locale", () => {
    expect(["_foo", "0foo", "alice", "Alice", "aaron", "bob"].sort(compareHandles)).toEqual([
      "0foo",
      "_foo",
      "aaron",
      "Alice",
      "alice",
      "bob",
    ]);
  });

  it("rejects entries split across lines", () => {
    expect(ENTRY_LINE.test('  "alice": {')).toBe(false);
    expect(ENTRY_LINE.test('  "alice": { "x": "alice_x" },')).toBe(true);
  });
});

describe("lookupSolverLinks (fixture registry)", () => {
  const fixture: SolverLinkRegistry = {
    alice: { x: "alice_x" },
    Alice: { x: "other_alice" },
    constructor: { x: "ctor_x" },
    at_prefixed: { x: "@alice_x" },
    path_injected: { x: "alice/status/1" },
    blocked_x: { x: "hitler123" },
    empty_x: { x: "" },
    no_x: {},
  };

  it("matches handles exactly and case-sensitively", () => {
    expect(lookupSolverLinks(fixture, "alice")).toEqual({ x: "alice_x" });
    expect(lookupSolverLinks(fixture, "Alice")).toEqual({ x: "other_alice" });
    expect(lookupSolverLinks(fixture, "ALICE")).toBeNull();
    expect(lookupSolverLinks(fixture, "nobody")).toBeNull();
  });

  it("returns listed entries for handles that shadow Object.prototype names", () => {
    expect(lookupSolverLinks(fixture, "constructor")).toEqual({ x: "ctor_x" });
  });

  it("ignores inherited object keys", () => {
    expect(lookupSolverLinks(fixture, "toString")).toBeNull();
    expect(lookupSolverLinks(fixture, "__proto__")).toBeNull();
    expect(lookupSolverLinks({}, "constructor")).toBeNull();
  });

  it("drops malformed or blocked X usernames at runtime", () => {
    expect(lookupSolverLinks(fixture, "at_prefixed")).toBeNull();
    expect(lookupSolverLinks(fixture, "path_injected")).toBeNull();
    expect(lookupSolverLinks(fixture, "blocked_x")).toBeNull();
    expect(lookupSolverLinks(fixture, "empty_x")).toBeNull();
    expect(lookupSolverLinks(fixture, "no_x")).toBeNull();
  });
});

describe("linksForProfile (route guard)", () => {
  const fixture: SolverLinkRegistry = { alice: { x: "alice_x" } };

  it("returns links when the response belongs to the route", () => {
    expect(linksForProfile(fixture, "alice", "alice")).toEqual({ x: "alice_x" });
    expect(linksForProfile(fixture, "alice", "ALICE")).toEqual({ x: "alice_x" });
  });

  it("drops links from a stale response after navigating to another handle", () => {
    expect(linksForProfile(fixture, "alice", "bob")).toBeNull();
  });
});

describe("xProfileUrl", () => {
  it("builds X profile URLs on a fixed origin", () => {
    expect(xProfileUrl("dadstrengthday")).toBe("https://x.com/dadstrengthday");
  });

  it("refuses anything but a valid X username", () => {
    for (const bad of ["", "@alice", "alice/status/1", "alice?x=1", "a".repeat(16), "javascript:alert(1)"]) {
      expect(() => xProfileUrl(bad), bad).toThrow();
    }
  });
});
