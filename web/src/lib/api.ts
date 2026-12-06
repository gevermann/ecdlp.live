import {
  ALL_CURVES,
  todayUtcDate,
  type CurveId,
  type CurveMetadata,
  type CurveTrack,
  type PublicKeyEncodingSpec,
  type Rfc9380SuiteSpec,
} from "@worker/curves";
import type { DerivedPublicKey, VerifiedBeacon } from "@worker/crypto";

export interface BreachedCanaryAlert {
  id: number;
  curveId: CurveId;
  displayName: string;
  handle: string;
  round: number;
  utcDate: string;
  solveMs: number;
  verifiedAtMs: number;
}

export interface CurveOverviewItem extends CurveMetadata {
  publicKey?: DerivedPublicKey;
  dailySolveCount: number;
  dailyFastestMs: number | null;
  dailyFirstBlood: {
    handle: string;
    solveMs: number;
    computeMs: number | null;
    verifiedAtMs: number;
  } | null;
  allTimeRecord: {
    id: number;
    handle: string;
    solveMs: number;
    computeMs: number | null;
    round: number;
    utcDate: string;
  } | null;
  totalCurveSolves?: number;
}

export interface OverviewResponse {
  beacon: VerifiedBeacon;
  nextDropSec: number;
  serverNowMs?: number;
  totalVerifiedBreaks: number;
  breachedCanaries: BreachedCanaryAlert[];
  curves: CurveOverviewItem[];
}

export interface LeaderboardEntry {
  rank: number;
  id: number;
  curveId: CurveId;
  round: number;
  utcDate: string;
  handle: string;
  signatureHex: string;
  publicKeyHex: string;
  verifiedAtMs: number;
  solveMs: number;
  computeMs: number | null;
  clientMeta: string | null;
  beaconRandomnessHex: string | null;
}

export interface LeaderboardResponse {
  scope: "daily" | "alltime";
  curve: CurveId | "all";
  utcDate: string;
  policy?: string;
  entries: LeaderboardEntry[];
}

export interface CurveHistoryPoint {
  utcDate: string;
  round: number;
  solveCount: number;
  fastestSolveMs: number;
  fastestComputeMs: number | null;
  firstBloodHandle: string | null;
}

export interface CurveDetailResponse {
  beacon: VerifiedBeacon;
  nextDropSec: number;
  serverNowMs?: number;
  breachedCanaries: BreachedCanaryAlert[];
  curve: CurveOverviewItem & { publicKey: DerivedPublicKey; totalCurveSolves: number };
  dailyEntries: LeaderboardEntry[];
  allTimeEntries: LeaderboardEntry[];
  history: CurveHistoryPoint[];
}

export interface HallOfFameCurveRecord {
  curveId: CurveId;
  displayName: string;
  alias: string;
  track?: CurveTrack;
  tier: "daily" | "stepping" | "canary";
  bits: number;
  effectiveSecurityBits?: number;
  totalSolves: number;
  fastestRecord: LeaderboardEntry | null;
  firstEverBreak: LeaderboardEntry | null;
  topRecords?: LeaderboardEntry[];
}

export interface HallOfFameSolver {
  rank: number;
  handle: string;
  dailyWins: number;
  totalSolves: number;
  curvesBroken: CurveId[];
  fastestSolveMs: number;
  firstSeenUtcDate: string;
}

export interface HallOfFameResponse {
  serverNowMs?: number;
  breachedCanaries: BreachedCanaryAlert[];
  totals: {
    totalVerifiedBreaks: number;
    uniqueSolvers: number;
    curvesEverBroken: number;
    totalCurves: number;
  };
  curveRecords: HallOfFameCurveRecord[];
  topSolvers: HallOfFameSolver[];
}

export interface HistoryPublicKeySummary {
  counter: number;
  compressedHex: string;
  x25519UHex: string | null;
  uncompressedHex?: string | null;
  xHex?: string;
  yHex?: string | null;
}

export interface HistoryChallengeItem {
  curveId: CurveId;
  displayName: string;
  alias?: string;
  track?: CurveTrack;
  tier?: "daily" | "stepping" | "canary";
  bits: number;
  publicKey: HistoryPublicKeySummary;
  solveCount: number;
  fastestSolveMs: number | null;
  firstBloodHandle: string | null;
}

export interface HistoryDayItem {
  utcDate: string;
  isAnnouncementDay: boolean;
  isPreAnnouncement: boolean;
  beacon: VerifiedBeacon;
  totalBreaks: number;
  challenges: HistoryChallengeItem[];
}

export interface DrandHistoryResponse {
  announcementDate: string;
  minContestDate: string;
  todayDate: string;
  chainHash: string;
  groupPublicKeyHex: string;
  serverNowMs?: number;
  breachedCanaries: BreachedCanaryAlert[];
  days: HistoryDayItem[];
  nextEndDate: string | null;
  hasMore: boolean;
}

export interface SubmitResponse {
  ok: true;
  submission: {
    id: number;
    curveId: CurveId;
    round: number;
    utcDate: string;
    handle: string;
    signatureHex: string;
    publicKeyHex: string;
    verifiedAtMs: number;
    solveMs: number;
    computeMs: number | null;
    verifiedBy: string;
  };
  dailyRank: number;
  isFirstBlood: boolean;
  isAllTimeRecord: boolean;
}

export interface AdminSubmitterInfo {
  ip: string | null;
  country: string | null;
  region: string | null;
  city: string | null;
  asn: number | null;
  asOrg: string | null;
  colo: string | null;
  tls: string | null;
  userAgent: string | null;
  origin: string | null;
  rayId: string | null;
}

export interface AdminSubmissionRecord {
  id: number;
  curveId: CurveId;
  round: number;
  utcDate: string;
  handle: string;
  signatureHex: string;
  publicKeyHex: string;
  verifiedAtMs: number;
  solveMs: number;
  computeMs: number | null;
  clientMeta: string | null;
  verifiedBy: string | null;
  beaconRandomnessHex: string | null;
  submitter: AdminSubmitterInfo;
}

export interface AdminSubmissionsResponse {
  summary: {
    totalSubmissions: number;
    uniqueHandles: number;
    uniqueIps: number;
    distinctCountries: number;
    curvesBroken: number;
    totalFailedAttempts: number;
    failedByReason: Record<string, number>;
  };
  limit: number;
  offset: number;
  submissions: AdminSubmissionRecord[];
}

const CURVE_META_BY_ID = new Map<CurveId, CurveMetadata>(ALL_CURVES.map((c) => [c.id, c]));

/** Hydrates slim `/api/overview` curve rows with static local CurveMetadata. */
function hydrateOverviewCurve(
  raw: Partial<CurveOverviewItem> & { id: CurveId }
): CurveOverviewItem {
  const meta = CURVE_META_BY_ID.get(raw.id);
  return {
    ...(meta as CurveMetadata),
    ...raw,
    dailySolveCount: raw.dailySolveCount ?? 0,
    dailyFastestMs: raw.dailyFastestMs ?? null,
    dailyFirstBlood: raw.dailyFirstBlood ?? null,
    allTimeRecord: raw.allTimeRecord ?? null,
  };
}

export function proofBundleUrl(proofId: number): string {
  return `/api/proof/${proofId}/bundle`;
}

export async function fetchOverview(
  utcDate?: string,
  signal?: AbortSignal
): Promise<OverviewResponse> {
  const today = todayUtcDate();
  const qs = utcDate && utcDate !== today ? `?date=${encodeURIComponent(utcDate)}` : "";
  const resp = await fetch(`/api/overview${qs}`, { signal });
  const data = (await resp.json()) as OverviewResponse & { error?: string };
  if (!resp.ok) {
    throw new Error(data.error || `HTTP ${resp.status}`);
  }
  return {
    ...data,
    curves: (data.curves ?? []).map(hydrateOverviewCurve),
  };
}

export async function fetchCurveDetail(
  curveId: CurveId,
  utcDate?: string,
  signal?: AbortSignal
): Promise<CurveDetailResponse> {
  const today = todayUtcDate();
  const qs = utcDate && utcDate !== today ? `?date=${encodeURIComponent(utcDate)}` : "";
  const resp = await fetch(`/api/curve/${encodeURIComponent(curveId)}${qs}`, { signal });
  const data = (await resp.json()) as CurveDetailResponse & { error?: string };
  if (!resp.ok) {
    throw new Error(data.error || `HTTP ${resp.status}`);
  }
  return data;
}

export async function fetchHallOfFame(signal?: AbortSignal): Promise<HallOfFameResponse> {
  const resp = await fetch("/api/hall-of-fame", { signal });
  const data = (await resp.json()) as HallOfFameResponse & { error?: string };
  if (!resp.ok) {
    throw new Error(data.error || `HTTP ${resp.status}`);
  }
  return data;
}

export async function fetchDrandHistory(
  params?: { end?: string; days?: number },
  signal?: AbortSignal
): Promise<DrandHistoryResponse> {
  const qs = new URLSearchParams();
  if (params?.end) qs.set("end", params.end);
  if (params?.days) qs.set("days", String(params.days));
  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  const resp = await fetch(`/api/history${suffix}`, { signal });
  const data = (await resp.json()) as DrandHistoryResponse & { error?: string };
  if (!resp.ok) {
    throw new Error(data.error || `HTTP ${resp.status}`);
  }
  return data;
}

export async function fetchLeaderboard(
  params: {
    scope: "daily" | "alltime";
    curve: CurveId | "all";
    utcDate: string;
    track?: CurveTrack;
  },
  signal?: AbortSignal
): Promise<LeaderboardResponse> {
  const qs = new URLSearchParams({
    scope: params.scope,
    curve: params.curve,
    date: params.utcDate,
  });
  if (params.track) {
    qs.set("track", params.track);
  }
  const resp = await fetch(`/api/leaderboard?${qs.toString()}`, { signal });
  const data = (await resp.json()) as LeaderboardResponse & { error?: string };
  if (!resp.ok) {
    throw new Error(data.error || `HTTP ${resp.status}`);
  }
  return data;
}

export async function fetchAdminSubmissions(
  token: string,
  params: { curve?: CurveId | "all"; q?: string; limit?: number; offset?: number } = {}
): Promise<AdminSubmissionsResponse> {
  const qs = new URLSearchParams();
  if (params.curve && params.curve !== "all") qs.set("curve", params.curve);
  if (params.q && params.q.trim()) qs.set("q", params.q.trim());
  if (params.limit) qs.set("limit", String(params.limit));
  if (params.offset) qs.set("offset", String(params.offset));
  const resp = await fetch(`/api/admin/submissions?${qs.toString()}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = (await resp.json()) as AdminSubmissionsResponse & { error?: string };
  if (!resp.ok) {
    throw new Error(data.error || `HTTP ${resp.status}`);
  }
  return data;
}

export async function deleteAdminSubmission(
  token: string,
  id: number
): Promise<{ ok: true; deletedId: number }> {
  const resp = await fetch(`/api/admin/submissions/${id}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = (await resp.json()) as { ok: true; deletedId: number; error?: string };
  if (!resp.ok) {
    throw new Error(data.error || `HTTP ${resp.status}`);
  }
  return data;
}

export async function submitProof(payload: {
  curveId: CurveId;
  round: number;
  handle: string;
  signatureHex: string;
  publicKeyHex?: string;
  clientMeta?: string;
  computeMs?: number | null;
}): Promise<SubmitResponse> {
  const resp = await fetch("/api/submissions", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      curve_id: payload.curveId,
      round: payload.round,
      handle: payload.handle,
      signature_hex: payload.signatureHex,
      public_key_hex: payload.publicKeyHex,
      client_meta: payload.clientMeta,
      compute_ms: payload.computeMs ?? undefined,
    }),
  });
  const data = (await resp.json()) as SubmitResponse & { error?: string };
  if (!resp.ok) {
    throw new Error(data.error || `HTTP ${resp.status}`);
  }
  return data;
}

export interface ProofBundleResponse {
  schema: string;
  canonicalUrl?: string;
  exportedAtUtc: string;
  isProductionCanaryBreach: boolean;
  derivation?: Rfc9380SuiteSpec & { version: string };
  publicKeyEncoding?: PublicKeyEncodingSpec;
  drand: {
    network: string;
    scheme: string;
    chainHash: string;
    groupPublicKeyHex: string;
    round: number;
    utcDate: string;
    beaconTimeSec: number;
    randomnessHex: string;
    signatureHex: string;
  };
  curve: {
    id: CurveId;
    displayName: string;
    alias: string;
    bits: number;
    sigScheme: string;
    derivedPublicKey: DerivedPublicKey;
  };
  proof: {
    id: number;
    handle: string;
    canonicalMessage: string;
    signatureHex: string;
    verifiedAtMs: number;
    verifiedAtUtc: string;
    solveMs: number;
    computeMsSelfReported: number | null;
    clientMeta: string | null;
  };
  offlineVerifyCommands: {
    fetchDrandBeacon: string;
    installRustCli: string;
    verifyWithRustCli: string;
  };
}

export async function fetchProofBundle(
  proofId: number,
  signal?: AbortSignal
): Promise<ProofBundleResponse> {
  const resp = await fetch(`/api/proof/${proofId}/bundle`, { signal });
  const data = (await resp.json()) as ProofBundleResponse & { error?: string };
  if (!resp.ok) {
    throw new Error(data.error || `Proof #${proofId} not found (HTTP ${resp.status})`);
  }
  return data;
}

let cachedAnonHandle: string | null = null;
let inFlightAnonHandle: Promise<string> | null = null;

export function randomFallbackAnonHandle(): string {
  const buf = new Uint8Array(4);
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    crypto.getRandomValues(buf);
  } else {
    for (let i = 0; i < buf.length; i++) buf[i] = Math.floor(Math.random() * 256);
  }
  const hex = Array.from(buf, (b) => b.toString(16).padStart(2, "0")).join("");
  return `anon_${hex}`;
}

export function getCachedAnonHandle(): string | null {
  return cachedAnonHandle;
}

export async function fetchAnonHandle(): Promise<string> {
  if (cachedAnonHandle) return cachedAnonHandle;
  if (!inFlightAnonHandle) {
    inFlightAnonHandle = fetch("/api/anon-handle", { cache: "no-store" })
      .then(async (resp) => {
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const data = (await resp.json()) as { handle?: string };
        if (data.handle && /^[A-Za-z0-9_]{1,15}$/.test(data.handle)) {
          cachedAnonHandle = data.handle;
          return data.handle;
        }
        throw new Error("Invalid handle payload");
      })
      .catch(() => {
        const fallback = randomFallbackAnonHandle();
        cachedAnonHandle = fallback;
        return fallback;
      })
      .finally(() => {
        inFlightAnonHandle = null;
      });
  }
  return inFlightAnonHandle;
}
