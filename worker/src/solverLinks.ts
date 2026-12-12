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

/** Returns the registry entry for an exact handle, ignoring inherited object keys. */
export function lookupSolverLinks(
  registry: SolverLinkRegistry,
  handle: string
): SolverLinks | null {
  if (!Object.hasOwn(registry, handle)) return null;
  return registry[handle] ?? null;
}

/** Returns the reviewed links for an exact handle, or `null` when none are listed. */
export function getSolverLinks(handle: string): SolverLinks | null {
  return lookupSolverLinks(SOLVER_LINKS, handle);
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

export function xProfileUrl(username: string): string {
  return `https://x.com/${username}`;
}
