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
import type { SpecialKeyNature, SpecialKeySlug } from "@worker/specialKeys";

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

export interface BreachedSpecialKeyAlert {
  id: number;
  slug: SpecialKeySlug;
  name: string;
  curveId: CurveId;
  keyNature: SpecialKeyNature;
  breachInterpretation: string;
  handle: string;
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
    verifiedAtMs?: number;
  } | null;
  totalCurveSolves?: number;
  pendingValidationCount?: number;
  pendingRoundValidationCount?: number;
}

export interface OverviewResponse {
  beacon: VerifiedBeacon;
  nextDropSec: number;
  serverNowMs?: number;
  totalVerifiedBreaks: number;
  breachedCanaries: BreachedCanaryAlert[];
  breachedSpecialKeys?: BreachedSpecialKeyAlert[];
  pendingSpecialValidationCount?: number;
  curves: CurveOverviewItem[];
}

export interface LeaderboardEntry {
  rank: number;
  id: number;
  curveId: CurveId;
  round: number;
  utcDate: string;
  handle: string;
  binding?: string | null;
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
  breachedSpecialKeys?: BreachedSpecialKeyAlert[];
  curve: CurveOverviewItem & {
    publicKey: DerivedPublicKey;
    totalCurveSolves: number;
    rfc9380?: Rfc9380SuiteSpec;
    parametersHex?: Record<string, string> | "standard-named-curve";
  };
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
  auxiliary?: boolean;
  bits: number;
  effectiveSecurityBits?: number;
  totalSolves: number;
  pendingValidationCount?: number;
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

export interface HallOfFameSpecialKeyRecord {
  slug: SpecialKeySlug;
  name: string;
  curveId: CurveId;
  year: string;
  keyNature: SpecialKeyNature;
  shortContext: string;
  totalSolves: number;
  pendingValidationCount: number;
  firstBreak: { id: number; handle: string; verifiedAtMs: number } | null;
  topRecords: Array<{ id: number; handle: string; verifiedAtMs: number }>;
}

export interface HallOfFameDailyLeader {
  handle: string;
  dailyWins: number;
  curvesWon: number;
  fastestSolveMs: number;
}

export interface HallOfFameResponse {
  utcDate?: string;
  serverNowMs?: number;
  breachedCanaries: BreachedCanaryAlert[];
  breachedSpecialKeys?: BreachedSpecialKeyAlert[];
  totals: {
    totalVerifiedBreaks: number;
    uniqueSolvers: number;
    curvesEverBroken: number;
    totalCurves: number;
  };
  curveRecords: HallOfFameCurveRecord[];
  specialKeyRecords?: HallOfFameSpecialKeyRecord[];
  topSolvers: HallOfFameSolver[];
  contestDailyLeaders?: HallOfFameDailyLeader[];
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
  breachedSpecialKeys?: BreachedSpecialKeyAlert[];
  days: HistoryDayItem[];
  nextEndDate: string | null;
  hasMore: boolean;
}

export interface PendingCurveReceipt {
  id: number;
  kind: "curve";
  curveId: CurveId;
  round: number;
  utcDate: string;
  handle: string;
  binding?: string | null;
  verifiedAtMs: number;
  solveMs: number;
  computeMs: number | null;
  verifiedBy: string;
  signatureSha256: string;
  receiptToken: string;
}

export interface PendingSpecialReceipt {
  id: number;
  kind: "special";
  slug: SpecialKeySlug;
  curveId: CurveId;
  handle: string;
  binding?: string | null;
  verifiedAtMs: number;
  verifiedBy: string;
  signatureSha256: string;
  receiptToken: string;
}

export type SubmitResponse =
  | {
      ok: true;
      status?: "accepted";
      submission: {
        id: number;
        curveId: CurveId;
        round: number;
        utcDate: string;
        handle: string;
        binding?: string | null;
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
  | {
      ok: true;
      status: "pending_validation";
      receipt: PendingCurveReceipt;
      message: string;
    };

export interface PendingStatusResponse {
  ok: true;
  pendingId: number;
  kind: "curve" | "special";
  status: "pending_validation" | "approved" | "rejected";
  curveId: CurveId;
  specialSlug: SpecialKeySlug | null;
  round: number | null;
  utcDate: string | null;
  submittedAtMs: number;
  solveMs: number | null;
  reviewedAtMs: number | null;
  acceptedSubmissionId: number | null;
  canonicalPath: string | null;
  canonicalUrl: string | null;
}

export interface AdminPendingItem {
  id: number;
  kind: "curve" | "special";
  status: "pending_validation" | "approved" | "rejected";
  curveId: CurveId;
  curveDisplayName: string;
  effectiveSecurityBits: number;
  isCanaryImpact: boolean;
  specialSlug: SpecialKeySlug | null;
  specialName: string | null;
  keyNature: string | null;
  breachInterpretation: string | null;
  round: number | null;
  utcDate: string | null;
  handle: string;
  binding?: string | null;
  signatureHex: string;
  publicKeyHex: string;
  submittedAtMs: number;
  solveMs: number | null;
  computeMs: number | null;
  clientMeta: string | null;
  verifiedBy: string | null;
  signatureFingerprintSha256: string;
  reviewedAtMs: number | null;
  reviewedBy: string | null;
  reviewerNote: string | null;
  acceptedSubmissionId: number | null;
  submitter: AdminSubmitterInfo;
}

export interface AdminPendingListResponse {
  counts: {
    pending: number;
    approved: number;
    rejected: number;
  };
  items: AdminPendingItem[];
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
  binding?: string | null;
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
    pendingValidationCount?: number;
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

export class ApiError extends Error {
  status: number;
  code?: string;
  existingId?: number;
  existingSolveMs?: number;
  retryAfterSec?: number;

  constructor(
    message: string,
    opts: {
      status: number;
      code?: string;
      existingId?: number;
      existingSolveMs?: number;
      retryAfterSec?: number;
    }
  ) {
    super(message);
    this.name = "ApiError";
    this.status = opts.status;
    this.code = opts.code;
    this.existingId = opts.existingId;
    this.existingSolveMs = opts.existingSolveMs;
    this.retryAfterSec = opts.retryAfterSec;
  }
}

function parseRetryAfterSec(resp: Response, data?: { retryAfterSec?: number }): number | undefined {
  if (typeof data?.retryAfterSec === "number" && Number.isFinite(data.retryAfterSec)) {
    return data.retryAfterSec;
  }
  const hdr = resp.headers.get("retry-after");
  if (!hdr) return undefined;
  const n = Number(hdr);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

export function proofBundleUrl(proofId: number): string {
  return `/api/proof/${proofId}/bundle`;
}

export function specialProofBundleUrl(proofId: number): string {
  return `/api/special/proof/${proofId}/bundle`;
}

export function proofOgImageUrl(
  proofId: number,
  opts?: { download?: boolean }
): string {
  const dl = opts?.download ? "&download=1" : "";
  return `/api/proof/${proofId}/og.png?v=2${dl}`;
}

let latestClockOffsetMs = 0;
let hasServerClockSync = false;

/** Best estimate of (authoritative UTC ms - client Date.now()). */
export function getServerClockOffsetMs(): number {
  return latestClockOffsetMs;
}

/** True once at least one API response has synchronized the client clock against Cloudflare/origin UTC. */
export function isServerClockSynced(): boolean {
  return hasServerClockSync;
}

function recordServerClockSample(
  resp: Response,
  t0Ms: number,
  t1Ms: number,
  originServerNowMs?: number
): void {
  const midpointMs = Math.round((t0Ms + t1Ms) / 2);
  const rawAge = resp.headers.get("Age");
  const ageSec = rawAge !== null ? Number(rawAge) : 0;
  const isFreshOrigin =
    typeof originServerNowMs === "number" &&
    Number.isFinite(originServerNowMs) &&
    (!Number.isFinite(ageSec) || ageSec <= 1);

  if (isFreshOrigin) {
    latestClockOffsetMs = originServerNowMs - midpointMs;
    hasServerClockSync = true;
    return;
  }

  const dateHeader = resp.headers.get("Date");
  if (dateHeader) {
    const parsedMs = Date.parse(dateHeader);
    if (Number.isFinite(parsedMs)) {
      // HTTP Date header has 1-second resolution (truncated); +500ms centers the quantization error.
      latestClockOffsetMs = parsedMs + 500 - midpointMs;
      hasServerClockSync = true;
    }
  }
}

export async function fetchOverview(
  utcDate?: string,
  signal?: AbortSignal,
  opts?: { explicitDate?: boolean }
): Promise<OverviewResponse> {
  const today = todayUtcDate();
  const useDateParam = Boolean(utcDate && (opts?.explicitDate || utcDate !== today));
  const qs = useDateParam && utcDate ? `?date=${encodeURIComponent(utcDate)}` : "";
  const t0 = Date.now();
  const resp = await fetch(`/api/overview${qs}`, {
    signal,
    ...(opts?.explicitDate ? { cache: "no-store" as const } : {}),
  });
  const t1 = Date.now();
  const data = (await resp.json()) as OverviewResponse & { error?: string; retryAfterSec?: number };
  recordServerClockSample(resp, t0, t1, data.serverNowMs);
  if (!resp.ok) {
    throw new ApiError(data.error || `HTTP ${resp.status}`, {
      status: resp.status,
      retryAfterSec: parseRetryAfterSec(resp, data),
    });
  }
  return {
    ...data,
    curves: (data.curves ?? []).map(hydrateOverviewCurve),
  };
}

export async function fetchCurveDetail(
  curveId: CurveId,
  utcDate?: string,
  signal?: AbortSignal,
  opts?: { explicitDate?: boolean }
): Promise<CurveDetailResponse> {
  const today = todayUtcDate();
  const useDateParam = Boolean(utcDate && (opts?.explicitDate || utcDate !== today));
  const qs = useDateParam && utcDate ? `?date=${encodeURIComponent(utcDate)}` : "";
  const t0 = Date.now();
  const resp = await fetch(`/api/curve/${encodeURIComponent(curveId)}${qs}`, {
    signal,
    ...(opts?.explicitDate ? { cache: "no-store" as const } : {}),
  });
  const t1 = Date.now();
  const data = (await resp.json()) as CurveDetailResponse & {
    error?: string;
    retryAfterSec?: number;
  };
  recordServerClockSample(resp, t0, t1, data.serverNowMs);
  if (!resp.ok) {
    throw new ApiError(data.error || `HTTP ${resp.status}`, {
      status: resp.status,
      retryAfterSec: parseRetryAfterSec(resp, data),
    });
  }
  return data;
}

export interface SolverCurveBest {
  curveId: CurveId;
  solveCount: number;
  fastestProofId: number;
  fastestSolveMs: number;
  fastestComputeMs: number | null;
  fastestUtcDate: string;
  lastUtcDate: string;
  holdsAllTimeRecord: boolean;
  isFirstEver: boolean;
}

export interface SolverHistoryResponse {
  handle: string;
  totalSolves: number;
  dailyWins: number;
  curvesBrokenCount: number;
  firstSeenUtcDate: string;
  lastSeenUtcDate: string;
  curveBests: SolverCurveBest[];
  entries: LeaderboardEntry[];
  hasMore: boolean;
  breachedCanaries: BreachedCanaryAlert[];
  breachedSpecialKeys?: BreachedSpecialKeyAlert[];
}

export async function fetchSolverHistory(
  handle: string,
  opts?: { curve?: CurveId | "all"; limit?: number; offset?: number },
  signal?: AbortSignal
): Promise<SolverHistoryResponse> {
  const params = new URLSearchParams();
  if (opts?.curve && opts.curve !== "all") params.set("curve", opts.curve);
  if (opts?.limit !== undefined) params.set("limit", String(opts.limit));
  if (opts?.offset !== undefined && opts.offset > 0) params.set("offset", String(opts.offset));
  const qs = params.toString() ? `?${params.toString()}` : "";
  const resp = await fetch(`/api/solver/${encodeURIComponent(handle)}${qs}`, { signal });
  const data = (await resp.json()) as SolverHistoryResponse & { error?: string };
  if (!resp.ok) {
    throw new ApiError(data.error || `HTTP ${resp.status}`, { status: resp.status });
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
  const data = (await resp.json()) as DrandHistoryResponse & {
    error?: string;
    retryAfterSec?: number;
  };
  if (!resp.ok) {
    throw new ApiError(data.error || `HTTP ${resp.status}`, {
      status: resp.status,
      retryAfterSec: parseRetryAfterSec(resp, data),
    });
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

export async function fetchPendingStatus(
  receiptToken: string
): Promise<PendingStatusResponse> {
  const resp = await fetch(`/api/pending-status/${encodeURIComponent(receiptToken)}`, {
    cache: "no-store",
  });
  const data = (await resp.json()) as PendingStatusResponse & { error?: string };
  if (!resp.ok) {
    throw new ApiError(data.error || `HTTP ${resp.status}`, { status: resp.status });
  }
  return data;
}

export async function fetchAdminPending(
  token: string,
  status: "pending_validation" | "approved" | "rejected" | "all" = "pending_validation",
  limit = 100
): Promise<AdminPendingListResponse> {
  const qs = new URLSearchParams({ status, limit: String(limit) });
  const resp = await fetch(`/api/admin/pending?${qs.toString()}`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  const data = (await resp.json()) as AdminPendingListResponse & { error?: string };
  if (!resp.ok) {
    throw new Error(data.error || `HTTP ${resp.status}`);
  }
  return data;
}

export async function downloadAdminPendingBundle(
  token: string,
  kind: "curve" | "special",
  id: number,
  suggestedFilename: string
): Promise<void> {
  const resp = await fetch(`/api/admin/pending/${kind}/${id}/bundle`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  if (!resp.ok) {
    let msg = `HTTP ${resp.status}`;
    try {
      const err = (await resp.json()) as { error?: string };
      if (err.error) msg = err.error;
    } catch {
      // Ignore parse errors
    }
    throw new Error(msg);
  }
  const text = await resp.text();
  const blob = new Blob([text], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = suggestedFilename;
  a.click();
  URL.revokeObjectURL(url);
}

export async function approveAdminPending(
  token: string,
  kind: "curve" | "special",
  id: number,
  payload: { reviewerNote?: string; expectedFingerprint?: string }
): Promise<{
  ok: true;
  kind: "curve" | "special";
  pendingId: number;
  acceptedSubmissionId: number;
  canonicalUrl: string;
  isProductionBreach: boolean;
}> {
  const resp = await fetch(`/api/admin/pending/${kind}/${id}/approve`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });
  const data = (await resp.json()) as {
    ok: true;
    kind: "curve" | "special";
    pendingId: number;
    acceptedSubmissionId: number;
    canonicalUrl: string;
    isProductionBreach: boolean;
    error?: string;
  };
  if (!resp.ok) {
    throw new Error(data.error || `HTTP ${resp.status}`);
  }
  return data;
}

export async function rejectAdminPending(
  token: string,
  kind: "curve" | "special",
  id: number,
  payload: { reviewerNote?: string }
): Promise<{ ok: true; kind: "curve" | "special"; pendingId: number; status: "rejected" }> {
  const resp = await fetch(`/api/admin/pending/${kind}/${id}/reject`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });
  const data = (await resp.json()) as {
    ok: true;
    kind: "curve" | "special";
    pendingId: number;
    status: "rejected";
    error?: string;
  };
  if (!resp.ok) {
    throw new Error(data.error || `HTTP ${resp.status}`);
  }
  return data;
}

export interface AdminXPostItem {
  id: number;
  dedupeKey: string;
  kind:
    | "daily_drop"
    | "first_ever"
    | "daily_first_blood"
    | "all_time_record"
    | "canary_breach"
    | "upcoming";
  curveId: string | null;
  round: number | null;
  submissionId: number | null;
  status: "pending" | "posted" | "skipped" | "failed";
  text: string;
  tweetId: string | null;
  errorMessage: string | null;
  createdAtMs: number;
  postedAtMs: number | null;
}

export interface AdminXPostsResponse {
  config: {
    enabled: boolean;
    credentialsConfigured: boolean;
    authMode?: "oauth2" | "oauth1" | "none";
    tokenExpiresAtMs?: number | null;
    environment: string;
    handle: string | null;
  };
  monthlyPostedCount: number;
  monthlyLimit: number;
  unsolvedCurves: Array<{
    id: CurveId;
    displayName: string;
    belowProductionLine: boolean;
  }>;
  upcomingDraft: string;
  posts: AdminXPostItem[];
}

export async function fetchAdminXPosts(
  token: string,
  limit = 40
): Promise<AdminXPostsResponse> {
  const resp = await fetch(`/api/admin/x/posts?limit=${limit}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = (await resp.json()) as AdminXPostsResponse & { error?: string };
  if (!resp.ok) {
    throw new Error(data.error || `HTTP ${resp.status}`);
  }
  return data;
}

export async function postAdminXAnnouncement(
  token: string,
  payload: { text: string; kind?: "upcoming" | "daily_drop"; dryRun?: boolean }
): Promise<{
  ok: boolean;
  dryRun?: boolean;
  weightedLength?: number;
  wouldPostLive?: boolean;
  result?: { outcome: string; postId: number | null; tweetId: string | null; error: string | null };
}> {
  const resp = await fetch("/api/admin/x/post", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });
  const data = (await resp.json()) as {
    ok: boolean;
    error?: string;
    dryRun?: boolean;
    weightedLength?: number;
    wouldPostLive?: boolean;
    result?: { outcome: string; postId: number | null; tweetId: string | null; error: string | null };
  };
  if (!resp.ok) {
    throw new Error(data.error || `HTTP ${resp.status}`);
  }
  return data;
}

export async function retryAdminXPost(
  token: string,
  retryPostId: number
): Promise<{ ok: true; post: AdminXPostItem }> {
  const resp = await fetch("/api/admin/x/post", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ retryPostId }),
  });
  const data = (await resp.json()) as { ok: true; post: AdminXPostItem; error?: string };
  if (!resp.ok) {
    throw new Error(data.error || `HTTP ${resp.status}`);
  }
  return data;
}

export async function submitProof(payload: {
  curveId: CurveId;
  round: number;
  handle: string;
  binding?: string | null;
  signatureHex: string;
  publicKeyHex?: string;
  clientMeta?: string;
  computeMs?: number | null;
}): Promise<SubmitResponse> {
  const normalizedBinding = payload.binding?.trim() ? payload.binding.trim() : undefined;
  const resp = await fetch("/api/submissions", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      curve_id: payload.curveId,
      round: payload.round,
      handle: payload.handle,
      ...(normalizedBinding ? { binding: normalizedBinding } : {}),
      signature_hex: payload.signatureHex,
      public_key_hex: payload.publicKeyHex,
      client_meta: payload.clientMeta,
      compute_ms: payload.computeMs ?? undefined,
    }),
  });
  const data = (await resp.json()) as SubmitResponse & {
    error?: string;
    code?: string;
    existingId?: number;
    existingSolveMs?: number;
  };
  if (!resp.ok) {
    throw new ApiError(data.error || `HTTP ${resp.status}`, {
      status: resp.status,
      code: data.code,
      existingId: data.existingId,
      existingSolveMs: data.existingSolveMs,
    });
  }
  return data;
}

export interface ProofTransparencyLog {
  protocol: string;
  mtlSuite: string;
  beta?: boolean;
  status: "sealed" | "unsealed";
  bucketKey: string;
  leafIndex: number;
  leafHex: string;
  contentHashHex: string;
  quarantineOrigin: {
    quarantineLeafIndex: number;
    commitmentHex: string;
  } | null;
  bucketLeafRunHex: string[];
  bucketHeadHex: string;
  dayContext?: {
    utcDate: string;
    drandRound: number;
    dayLeafCount: number;
    dayHeadHex: string;
    bucketHeadsHex: string[];
  };
  vaultContext?: {
    vaultLeafCount: number;
    vaultHeadHex: string;
    vaultBucketHeadsHex: string[];
  };
  snapshot?: {
    pubSnapshotHex: string;
    vaultHeadHex: string;
    dayHeads: Array<{
      utcDate: string;
      drandRound: number;
      dayLeafCount: number;
      dayHeadHex: string;
    }>;
    totalLeafCount: number;
    dayCount: number;
  };
  landmark?: {
    landmarkIndex: number;
    slotKey: string;
    sealedAtMs: number;
    windowLeafCount?: number;
    prevLandmarkIndex?: number | null;
    nextLandmarkIndex?: number | null;
    totalLandmarks?: number;
    drandRound: number;
    drandRandomnessHex: string;
    prevRoughtimeSrepSha256Hex: string;
    landmarkMessageHex: string;
    mtlSidHex: string;
    mtlPublicKeyHex: string;
    mlDsaSignatureHex?: string;
    condensedSignatureHex: string;
    signedLadderHex: string;
    roughtimeAnchors: Array<{
      serverName: string;
      serverPublicKeyHex: string;
      midpointSec: number;
      radiusSec: number;
      srepSha256Hex: string;
      requestPacketHex: string;
      responsePacketHex: string;
    }>;
  };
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
    binding?: string | null;
    canonicalMessage: string;
    signatureHex: string;
    verifiedAtMs: number;
    verifiedAtUtc: string;
    solveMs: number;
    computeMsSelfReported: number | null;
    clientMeta: string | null;
  };
  transparencyLog?: ProofTransparencyLog | null;
  offlineVerifyCommands: {
    fetchDrandBeacon: string;
    downloadPrebuiltBinaries?: string;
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

export interface SpecialKeySummaryItem {
  slug: SpecialKeySlug;
  name: string;
  curveId: CurveId;
  curveDisplayName: string;
  effectiveSecurityBits: number;
  expectedRhoOps: string;
  year: string;
  keyNature: SpecialKeyNature;
  shortContext: string;
  sourceLabel: string;
  publicKeyHex: string;
  solveCount: number;
  pendingValidationCount?: number;
  firstBreak: {
    id: number;
    handle: string;
    verifiedAtMs: number;
  } | null;
}

export interface SpecialKeysListResponse {
  breachedCanaries: BreachedCanaryAlert[];
  breachedSpecialKeys: BreachedSpecialKeyAlert[];
  pendingValidationTotal?: number;
  keys: SpecialKeySummaryItem[];
}

export interface SpecialProofEntry {
  id: number;
  slug: SpecialKeySlug;
  curveId: CurveId;
  handle: string;
  binding?: string | null;
  signatureHex: string;
  publicKeyHex: string;
  verifiedAtMs: number;
  clientMeta: string | null;
  verifiedBy: string | null;
}

export interface SpecialKeyDetailResponse {
  breachedCanaries: BreachedCanaryAlert[];
  breachedSpecialKeys: BreachedSpecialKeyAlert[];
  specialKey: {
    slug: SpecialKeySlug;
    name: string;
    curveId: CurveId;
    year: string;
    keyNature: SpecialKeyNature;
    shortContext: string;
    provenanceSummary: string;
    breachInterpretation: string;
    sourceLabel: string;
    sourceUrl: string;
    verifyCommand: string;
    nativeEncodingLabel: string | null;
    nativeEncodingValue: string | null;
    canonicalMessageTemplate: string;
    publicKey: DerivedPublicKey;
    curve: {
      id: CurveId;
      displayName: string;
      alias: string;
      bits: number;
      effectiveSecurityBits: number;
      expectedRhoOps: string;
      sigScheme: string;
      sigBytes: number;
      track: CurveTrack;
    };
    solveCount: number;
    pendingValidationCount?: number;
    firstBreak: {
      id: number;
      handle: string;
      verifiedAtMs: number;
    } | null;
  };
  entries: SpecialProofEntry[];
}

export type SpecialSubmitResponse =
  | {
      ok: true;
      status?: "accepted";
      submission: {
        id: number;
        slug: SpecialKeySlug;
        curveId: CurveId;
        handle: string;
        binding?: string | null;
        signatureHex: string;
        publicKeyHex: string;
        verifiedAtMs: number;
        verifiedBy: string;
      };
      isFirstBreak: boolean;
    }
  | {
      ok: true;
      status: "pending_validation";
      receipt: PendingSpecialReceipt;
      message: string;
    };

export async function fetchSpecialKeys(
  signal?: AbortSignal
): Promise<SpecialKeysListResponse> {
  const resp = await fetch("/api/special", { signal });
  const data = (await resp.json()) as SpecialKeysListResponse & { error?: string };
  if (!resp.ok) {
    throw new ApiError(data.error || `HTTP ${resp.status}`, { status: resp.status });
  }
  return data;
}

export async function fetchSpecialKeyDetail(
  slug: SpecialKeySlug,
  signal?: AbortSignal
): Promise<SpecialKeyDetailResponse> {
  const resp = await fetch(`/api/special/${encodeURIComponent(slug)}`, { signal });
  const data = (await resp.json()) as SpecialKeyDetailResponse & { error?: string };
  if (!resp.ok) {
    throw new ApiError(data.error || `HTTP ${resp.status}`, { status: resp.status });
  }
  return data;
}

export async function submitSpecialProof(payload: {
  slug: SpecialKeySlug;
  handle: string;
  binding?: string | null;
  signatureHex: string;
  publicKeyHex?: string;
  clientMeta?: string;
}): Promise<SpecialSubmitResponse> {
  const normalizedBinding = payload.binding?.trim() ? payload.binding.trim() : undefined;
  const resp = await fetch(`/api/special/${encodeURIComponent(payload.slug)}/submissions`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      handle: payload.handle,
      ...(normalizedBinding ? { binding: normalizedBinding } : {}),
      signature_hex: payload.signatureHex,
      public_key_hex: payload.publicKeyHex,
      client_meta: payload.clientMeta,
    }),
  });
  const data = (await resp.json()) as SpecialSubmitResponse & {
    error?: string;
    code?: string;
    existingId?: number;
  };
  if (!resp.ok) {
    throw new ApiError(data.error || `HTTP ${resp.status}`, {
      status: resp.status,
      code: data.code,
      existingId: data.existingId,
    });
  }
  return data;
}

const CUSTOM_HANDLE_STORAGE_KEY = "ecdlp_custom_handle_v1";
const ANON_HANDLE_STORAGE_KEY = "ecdlp_anon_handle_v1";
const VALID_HANDLE_RE = /^[A-Za-z0-9_]{1,15}$/;

let cachedAnonHandle: string | null = null;
let inFlightAnonHandle: Promise<string> | null = null;

export function getSavedCustomHandle(): string | null {
  try {
    if (typeof window === "undefined") return null;
    const raw = window.localStorage.getItem(CUSTOM_HANDLE_STORAGE_KEY)?.trim() ?? "";
    return VALID_HANDLE_RE.test(raw) ? raw : null;
  } catch {
    return null;
  }
}

export function saveCustomHandle(handle: string): void {
  try {
    if (typeof window === "undefined") return;
    const trimmed = handle.trim();
    if (!trimmed) {
      window.localStorage.removeItem(CUSTOM_HANDLE_STORAGE_KEY);
      return;
    }
    if (VALID_HANDLE_RE.test(trimmed) && !/^anon_[0-9a-f]{8}$/i.test(trimmed)) {
      window.localStorage.setItem(CUSTOM_HANDLE_STORAGE_KEY, trimmed);
    }
  } catch {
    // Ignore storage quota / strict privacy errors
  }
}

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
  if (cachedAnonHandle) return cachedAnonHandle;
  try {
    if (typeof window !== "undefined") {
      const stored = window.sessionStorage.getItem(ANON_HANDLE_STORAGE_KEY)?.trim() ?? "";
      if (VALID_HANDLE_RE.test(stored)) {
        cachedAnonHandle = stored;
        return stored;
      }
    }
  } catch {
    // Ignore sessionStorage errors
  }
  return null;
}

function storeCachedAnonHandle(handle: string): void {
  cachedAnonHandle = handle;
  try {
    if (typeof window !== "undefined") {
      window.sessionStorage.setItem(ANON_HANDLE_STORAGE_KEY, handle);
    }
  } catch {
    // Ignore sessionStorage errors
  }
}

export async function fetchAnonHandle(): Promise<string> {
  const cached = getCachedAnonHandle();
  if (cached) return cached;
  if (!inFlightAnonHandle) {
    inFlightAnonHandle = fetch("/api/anon-handle", { cache: "no-store" })
      .then(async (resp) => {
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const data = (await resp.json()) as { handle?: string };
        if (data.handle && VALID_HANDLE_RE.test(data.handle)) {
          storeCachedAnonHandle(data.handle);
          return data.handle;
        }
        throw new Error("Invalid handle payload");
      })
      .catch(() => {
        const fallback = randomFallbackAnonHandle();
        storeCachedAnonHandle(fallback);
        return fallback;
      })
      .finally(() => {
        inFlightAnonHandle = null;
      });
  }
  return inFlightAnonHandle;
}

// =============================================================================
// Ordered Transparency Log (Clause 10, Beta) Client API
// =============================================================================

export interface TlogWindowEntryItem {
  leafIndex: number;
  leafType: 1 | 2;
  scope: "curve" | "vault";
  bucketKey: string;
  utcDate: string | null;
  targetId: string;
  round: number | null;
  receivedAtMs: number;
  solveMs: number;
  contentHashHex: string;
  sealedLandmarkIndex: number | null;
  submissionId: number | null;
  specialSubmissionId: number | null;
  handle: string | null;
  binding: string | null;
}

export interface TlogLandmarkDetailResponse {
  beta?: boolean;
  landmarkIndex: number;
  slotKey: string;
  sealedAtMs: number;
  sealedAtUtc: string;
  navigation: {
    prevLandmarkIndex: number | null;
    nextLandmarkIndex: number | null;
    totalLandmarks: number;
  };
  windowLeafCount?: number;
  windowEntries?: TlogWindowEntryItem[];
  drand: {
    round: number;
    randomnessHex: string;
    signatureHex: string;
  };
  snapshot: {
    pubSnapshotHex: string;
    vaultHeadHex: string;
    dayHeads: Array<{
      utcDate: string;
      drandRound: number;
      dayLeafCount: number;
      dayHeadHex: string;
    }>;
    totalLeafCount: number;
    dayCount: number;
  };
  prevRoughtimeSrepSha256Hex: string;
  landmarkMessageHex: string;
  mtl: {
    suite: string;
    sidHex: string;
    publicKeyHex: string;
    randomizerHex: string;
    leafHashHex: string;
    rungCount: number;
    rungs: Array<{
      leftIndex: number;
      rightIndex: number;
      hashHex: string;
    }>;
    ladderHex: string;
    signatureHex: string;
    signedLadderHex: string;
    condensedSignatureHex?: string;
  };
  roughtimeNonceHex: string;
  roughtimeAnchors: Array<{
    serverName: string;
    serverPublicKeyHex: string;
    midpointSec: number;
    radiusSec: number;
    srepSha256Hex: string;
    requestPacketHex: string;
    responsePacketHex: string;
    anchoredAtMs: number;
  }>;
}

export interface TlogStatusResponse {
  protocol: string;
  mtlSuite: string;
  beta?: boolean;
  configured: boolean;
  sidHex: string | null;
  mlDsaPublicKeyHex: string | null;
  taperedSchedule: ReadonlyArray<{
    phase: number;
    label: string;
    windowUtc: string;
    cadenceSec: number;
    slotCount: number;
  }>;
  totalLeaves: number;
  unsealedLeaves: number;
  quarantineLeaves: number;
  totalLandmarks?: number;
  latestLandmarkIndex: number | null;
  latestLandmark: TlogLandmarkDetailResponse | null;
}

export interface TlogLandmarkSummaryItem {
  landmarkIndex: number;
  slotKey: string;
  sealedAtMs: number;
  sealedAtUtc: string;
  drandRound: number;
  pubSnapshotHex: string;
  totalLeafCount: number;
  dayCount: number;
  windowLeafCount: number;
  windowPublicCount: number;
  windowQuarantineCount: number;
  mtlSidHex: string;
  signaturePreviewHex: string;
  signatureBytes: number;
}

export interface TlogLandmarksListResponse {
  protocol: string;
  mtlSuite: string;
  beta?: boolean;
  totalLandmarks: number;
  limit: number;
  offset: number;
  hasMore: boolean;
  landmarks: TlogLandmarkSummaryItem[];
}

export interface TlogBucketProofResponse {
  protocol: string;
  beta?: boolean;
  scope: "curve" | "vault";
  bucketKey: string;
  utcDate: string | null;
  targetId: string;
  leafCount: number;
  isUnbroken: boolean;
  bucketHeadHex: string;
  navigation?: {
    prevUtcDate: string | null;
    nextUtcDate: string | null;
    prevSlug: SpecialKeySlug | null;
    nextSlug: SpecialKeySlug | null;
  };
  leaves: Array<{
    leafIndex: number;
    leafType: number;
    leafHex: string;
    decoded: {
      leafType: 1 | 2;
      leafIndex: number;
      isFinal: boolean;
      receivedAtMs: number;
      solveMs: number;
      contentHashHex: string;
      bindingHashHex: string;
      quarantineOriginLeafIndex: number | null;
      quarantineOriginCommitmentHex: string | null;
    };
    sealedLandmarkIndex: number | null;
    submissionId: number | null;
    specialSubmissionId: number | null;
    handle: string | null;
    binding: string | null;
  }>;
  dayContext?: {
    utcDate: string;
    drandRound: number;
    dayLeafCount: number;
    dayHeadHex: string;
    bucketHeads: Array<{
      curveId: CurveId;
      bucketKey: string;
      leafCount: number;
      headHex: string;
    }>;
  };
  vaultContext?: {
    vaultLeafCount: number;
    vaultHeadHex: string;
    vaultBucketHeads: Array<{
      slug: SpecialKeySlug;
      bucketKey: string;
      leafCount: number;
      headHex: string;
    }>;
  };
  snapshot: {
    landmarkIndex: number | null;
    pubSnapshotHex: string;
    vaultHeadHex: string;
    dayHeads: Array<{
      utcDate: string;
      drandRound: number;
      dayLeafCount: number;
      dayHeadHex: string;
    }>;
    totalLeafCount: number;
    dayCount: number;
  };
  landmark: TlogLandmarkDetailResponse | null;
}

export async function fetchTlogStatus(signal?: AbortSignal): Promise<TlogStatusResponse> {
  const resp = await fetch("/api/tlog/status", { signal });
  const data = (await resp.json()) as TlogStatusResponse & { error?: string };
  if (!resp.ok) {
    throw new ApiError(data.error || `HTTP ${resp.status}`, { status: resp.status });
  }
  return data;
}

export async function fetchTlogLandmarks(
  opts?: { limit?: number; offset?: number },
  signal?: AbortSignal
): Promise<TlogLandmarksListResponse> {
  const qs = new URLSearchParams();
  if (opts?.limit !== undefined) qs.set("limit", String(opts.limit));
  if (opts?.offset !== undefined && opts.offset > 0) qs.set("offset", String(opts.offset));
  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  const resp = await fetch(`/api/tlog/landmarks${suffix}`, { signal });
  const data = (await resp.json()) as TlogLandmarksListResponse & { error?: string };
  if (!resp.ok) {
    throw new ApiError(data.error || `HTTP ${resp.status}`, { status: resp.status });
  }
  return data;
}

export async function fetchTlogLandmark(
  landmarkIndex: number,
  signal?: AbortSignal
): Promise<TlogLandmarkDetailResponse> {
  const resp = await fetch(`/api/tlog/ladder/${landmarkIndex}`, { signal });
  const data = (await resp.json()) as TlogLandmarkDetailResponse & { error?: string };
  if (!resp.ok) {
    throw new ApiError(data.error || `HTTP ${resp.status}`, { status: resp.status });
  }
  return data;
}

export async function fetchTlogCurveBucket(
  utcDate: string,
  curveId: CurveId,
  landmarkIndex?: number,
  signal?: AbortSignal
): Promise<TlogBucketProofResponse> {
  const qs = landmarkIndex !== undefined ? `?landmark=${landmarkIndex}` : "";
  const resp = await fetch(
    `/api/tlog/bucket/curve/${encodeURIComponent(utcDate)}/${encodeURIComponent(curveId)}${qs}`,
    { signal }
  );
  const data = (await resp.json()) as TlogBucketProofResponse & { error?: string };
  if (!resp.ok) {
    throw new ApiError(data.error || `HTTP ${resp.status}`, { status: resp.status });
  }
  return data;
}

export async function fetchTlogVaultBucket(
  slug: SpecialKeySlug,
  landmarkIndex?: number,
  signal?: AbortSignal
): Promise<TlogBucketProofResponse> {
  const qs = landmarkIndex !== undefined ? `?landmark=${landmarkIndex}` : "";
  const resp = await fetch(`/api/tlog/bucket/vault/${encodeURIComponent(slug)}${qs}`, { signal });
  const data = (await resp.json()) as TlogBucketProofResponse & { error?: string };
  if (!resp.ok) {
    throw new ApiError(data.error || `HTTP ${resp.status}`, { status: resp.status });
  }
  return data;
}
