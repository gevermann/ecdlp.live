import type { CurveId, CurveMetadata } from "@worker/curves";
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
  publicKey: DerivedPublicKey;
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
  serverNowMs: number;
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
  serverNowMs: number;
  breachedCanaries: BreachedCanaryAlert[];
  curve: CurveOverviewItem & { totalCurveSolves: number };
  dailyEntries: LeaderboardEntry[];
  allTimeEntries: LeaderboardEntry[];
  history: CurveHistoryPoint[];
}

export interface HallOfFameCurveRecord {
  curveId: CurveId;
  displayName: string;
  alias: string;
  tier: "daily" | "stepping" | "canary";
  bits: number;
  totalSolves: number;
  fastestRecord: LeaderboardEntry | null;
  firstEverBreak: LeaderboardEntry | null;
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
  serverNowMs: number;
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

export interface HistoryChallengeItem {
  curveId: CurveId;
  displayName: string;
  alias: string;
  tier: "daily" | "stepping" | "canary";
  bits: number;
  publicKey: DerivedPublicKey;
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
  serverNowMs: number;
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

export function proofBundleUrl(proofId: number): string {
  return `/api/proof/${proofId}/bundle`;
}

export async function fetchOverview(utcDate?: string): Promise<OverviewResponse> {
  const qs = utcDate ? `?date=${encodeURIComponent(utcDate)}` : "";
  const resp = await fetch(`/api/overview${qs}`);
  const data = (await resp.json()) as OverviewResponse & { error?: string };
  if (!resp.ok) {
    throw new Error(data.error || `HTTP ${resp.status}`);
  }
  return data;
}

export async function fetchCurveDetail(
  curveId: CurveId,
  utcDate?: string
): Promise<CurveDetailResponse> {
  const qs = utcDate ? `?date=${encodeURIComponent(utcDate)}` : "";
  const resp = await fetch(`/api/curve/${encodeURIComponent(curveId)}${qs}`);
  const data = (await resp.json()) as CurveDetailResponse & { error?: string };
  if (!resp.ok) {
    throw new Error(data.error || `HTTP ${resp.status}`);
  }
  return data;
}

export async function fetchHallOfFame(): Promise<HallOfFameResponse> {
  const resp = await fetch("/api/hall-of-fame");
  const data = (await resp.json()) as HallOfFameResponse & { error?: string };
  if (!resp.ok) {
    throw new Error(data.error || `HTTP ${resp.status}`);
  }
  return data;
}

export async function fetchDrandHistory(params?: {
  end?: string;
  days?: number;
}): Promise<DrandHistoryResponse> {
  const qs = new URLSearchParams();
  if (params?.end) qs.set("end", params.end);
  if (params?.days) qs.set("days", String(params.days));
  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  const resp = await fetch(`/api/history${suffix}`);
  const data = (await resp.json()) as DrandHistoryResponse & { error?: string };
  if (!resp.ok) {
    throw new Error(data.error || `HTTP ${resp.status}`);
  }
  return data;
}

export async function fetchLeaderboard(params: {
  scope: "daily" | "alltime";
  curve: CurveId | "all";
  utcDate: string;
}): Promise<LeaderboardResponse> {
  const qs = new URLSearchParams({
    scope: params.scope,
    curve: params.curve,
    date: params.utcDate,
  });
  const resp = await fetch(`/api/leaderboard?${qs.toString()}`);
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
