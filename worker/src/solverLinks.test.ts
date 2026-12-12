import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { HANDLE_REGEX, isBlockedHandle } from "./curves";
import solverLinksJson from "./solverLinks.json";
import {
  X_USERNAME_REGEX,
  linksForProfile,
  lookupSolverLinks,
  xProfileUrl,
  type SolverLinkRegistry,
} from "./solverLinks";

const ALLOWED_KEYS = new Set(["x"]);
const REGISTRY_PATH = path.resolve(__dirname, "solverLinks.json");

/**
 * Reads top-level keys in source order. `JSON.parse` and `Object.keys` move integer-like
 * keys such as `2` and `10` to the front, so ordering is checked on the file text.
 */
function sourceOrderKeys(text: string): string[] {
  return [...text.matchAll(/^ {2}"([^"]+)"\s*:/gm)].map((m) => m[1]);
}

describe("solverLinks.json (live registry)", () => {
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

  it("lists handles in case-insensitive alphabetical source order, one per line", () => {
    const keys = sourceOrderKeys(fs.readFileSync(REGISTRY_PATH, "utf8"));
    expect(keys).toHaveLength(entries.length);
    const sorted = [...keys].sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
    expect(keys).toEqual(sorted);
  });
});

describe("sourceOrderKeys", () => {
  it("keeps integer-like handles in file order", () => {
    const text = '{\n  "10": { "x": "a" },\n  "2": { "x": "b" }\n}\n';
    expect(sourceOrderKeys(text)).toEqual(["10", "2"]);
    expect(Object.keys(JSON.parse(text))).toEqual(["2", "10"]);
  });
});

describe("lookupSolverLinks (fixture registry)", () => {
  const fixture: SolverLinkRegistry = {
    alice: { x: "alice_x" },
    Alice: { x: "other_alice" },
    constructor: { x: "ctor_x" },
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
});
