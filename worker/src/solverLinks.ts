import { isBlockedHandle } from "./curves";
import solverLinksJson from "./solverLinks.json";

/**
 * Maintainer-reviewed contact links for ecdlp.live solver handles.
 *
 * Handles carry no account or key, so anyone can submit proofs under a listed handle. An
 * entry records a reviewed contact for the handle, not authorship of every proof filed
 * under it. Entries live in `solverLinks.json`, keyed by the exact case-sensitive handle
 * stored in `solver_stats`. Links stay out of signed messages, proof bundles, and the
 * transparency log.
 */
export interface SolverLinks {
  /** X username without the leading `@`. */
  x?: string;
}

export type SolverLinkRegistry = Readonly<Record<string, SolverLinks>>;

/** X usernames: 1 to 15 ASCII letters, digits, or underscores. */
export const X_USERNAME_REGEX = /^[A-Za-z0-9_]{1,15}$/;

export const SOLVER_LINKS: SolverLinkRegistry = solverLinksJson;

/**
 * Returns the validated registry entry for an exact handle. Inherited object keys never
 * match, and a malformed X username is dropped at runtime rather than rendered, so a bad
 * entry that skipped the test suite still cannot produce a broken or injected URL.
 */
export function lookupSolverLinks(
  registry: SolverLinkRegistry,
  handle: string
): SolverLinks | null {
  if (!Object.hasOwn(registry, handle)) return null;
  const entry: unknown = registry[handle];
  if (typeof entry !== "object" || entry === null) return null;
  const x = (entry as { x?: unknown }).x;
  if (typeof x !== "string" || !X_USERNAME_REGEX.test(x) || isBlockedHandle(x)) return null;
  return { x };
}

/**
 * Returns links for a loaded profile only when the API response belongs to the current
 * route. The API resolves handles case-insensitively, so the comparison folds case; the
 * registry lookup itself uses the stored spelling from the response.
 */
export function linksForProfile(
  registry: SolverLinkRegistry,
  responseHandle: string,
  routeHandle: string
): SolverLinks | null {
  if (responseHandle.toLowerCase() !== routeHandle.trim().toLowerCase()) return null;
  return lookupSolverLinks(registry, responseHandle);
}

/** Builds an X profile URL on a fixed origin. Throws on anything but a valid X username. */
export function xProfileUrl(username: string): string {
  if (!X_USERNAME_REGEX.test(username)) {
    throw new Error(`Invalid X username: ${JSON.stringify(username)}`);
  }
  return `https://x.com/${username}`;
}
