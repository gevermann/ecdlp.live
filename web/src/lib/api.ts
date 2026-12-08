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
  keyNature: "operational_key" | "no_private_key";
  shortContext: string;
  totalSolves: number;
  pendingValidationCount: number;
  firstBreak: { id: number; handle: string; verifiedAtMs: number } | null;
  topRecords: Array<{ id: number; handle: string; verifiedAtMs: number }>;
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

export async function fetchOverview(
  utcDate?: string,
  signal?: AbortSignal
): Promise<OverviewResponse> {
  const today = todayUtcDate();
  const qs = utcDate && utcDate !== today ? `?date=${encodeURIComponent(utcDate)}` : "";
  const resp = await fetch(`/api/overview${qs}`, { signal });
  const data = (await resp.json()) as OverviewResponse & { error?: string; retryAfterSec?: number };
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
  signal?: AbortSignal
): Promise<CurveDetailResponse> {
  const today = todayUtcDate();
  const qs = utcDate && utcDate !== today ? `?date=${encodeURIComponent(utcDate)}` : "";
  const resp = await fetch(`/api/curve/${encodeURIComponent(curveId)}${qs}`, { signal });
  const data = (await resp.json()) as CurveDetailResponse & {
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
  signatureHex: string;
  publicKeyHex?: string;
  clientMeta?: string;
}): Promise<SpecialSubmitResponse> {
  const resp = await fetch(`/api/special/${encodeURIComponent(payload.slug)}/submissions`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      handle: payload.handle,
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
