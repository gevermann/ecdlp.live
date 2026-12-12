import solverLinksJson from "./solverLinks.json";

/**
 * Maintainer-reviewed map from an ecdlp.live solver handle to the solver's X account.
 *
 * Handles carry no account or key, so a link is only as trustworthy as the review of the
 * pull request that added it. Entries live in `solverLinks.json`, keyed by the exact
 * case-sensitive handle stored in `solver_stats`. Links stay out of signed messages,
 * proof bundles, and the transparency log.
 */
export interface SolverLinks {
  /** X username without the leading `@`. */
  x?: string;
}

/** X usernames: 1 to 15 ASCII letters, digits, or underscores. */
export const X_USERNAME_REGEX = /^[A-Za-z0-9_]{1,15}$/;

export const SOLVER_LINKS: Readonly<Record<string, SolverLinks>> = solverLinksJson;

/** Returns the reviewed links for an exact handle, or `null` when none are listed. */
export function getSolverLinks(handle: string): SolverLinks | null {
  if (!Object.hasOwn(SOLVER_LINKS, handle)) return null;
  return SOLVER_LINKS[handle] ?? null;
}

export function xProfileUrl(username: string): string {
  return `https://x.com/${username}`;
}
