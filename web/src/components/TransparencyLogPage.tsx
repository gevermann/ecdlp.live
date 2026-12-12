import { useCallback, useEffect, useState, type CSSProperties } from "react";
import { Link, useNavigate, useParams } from "react-router";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Lock,
  RefreshCw,
  ShieldCheck,
} from "@/components/icons";
import { CopyButton } from "@/components/CopyButton";
import { CurveGlyph } from "@/components/CurveGlyph";
import { isStagingEnvironment } from "@/components/StagingBanner";
import { Button } from "@/components/ui/button";
import {
  fetchTlogCurveBucket,
  fetchTlogLandmark,
  fetchTlogLandmarks,
  fetchTlogStatus,
  fetchTlogVaultBucket,
  type TlogBucketProofResponse,
  type TlogLandmarkDetailResponse,
  type TlogLandmarkSummaryItem,
  type TlogStatusResponse,
  type TlogWindowEntryItem,
} from "@/lib/api";
import { formatDurationMs, formatReadableUtcDate } from "@/lib/format";
import { CURVE_PRESENTATION } from "@/lib/humanCopy";
import type { BrowserTlogVerification } from "@/lib/tlogVerify";
import { useCopyFeedback } from "@/lib/useCopyFeedback";
import {
  DRAND_QUICKNET,
  getActivePairingCurves,
  getActivePrimeCurves,
  getCurveMeta,
  isCurveId,
  todayUtcDate,
  type CurveId,
} from "@worker/curves";
import {
  getSpecialKeySpec,
  isSpecialKeySlug,
  SPECIAL_KEYS,
  type SpecialKeySlug,
} from "@worker/specialKeys";

export type TransparencyLogViewMode = "overview" | "landmark" | "curve-bucket" | "vault-bucket";

interface TransparencyLogPageProps {
  mode: TransparencyLogViewMode;
}

function formatUtcTimestamp(ms: number): string {
  const dt = new Date(ms);
  if (!Number.isFinite(dt.getTime())) return "n/a";
  const iso = dt.toISOString();
  return `${iso.slice(0, 10)} ${iso.slice(11, 19)} UTC`;
}

function shortHex(hex: string, head = 16, tail = 12): string {
  if (hex.length <= head + tail + 3) return hex;
  return `${hex.slice(0, head)}…${hex.slice(-tail)}`;
}

function VerificationBadge({
  checking,
  result,
  unsealedText = "Awaiting next checkpoint",
}: {
  checking: boolean;
  result: BrowserTlogVerification | null;
  unsealedText?: string;
}) {
  if (checking) {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-secondary">
        <ShieldCheck className="h-3.5 w-3.5 text-ochre shrink-0" />
        <span>Verifying locally…</span>
      </span>
    );
  }
  if (!result) return null;
  if (result.status === "verified") {
    return (
      <span
        title={result.detail}
        className="inline-flex items-center gap-1.5 text-xs font-medium text-moss"
      >
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
        <span>Verified in browser</span>
      </span>
    );
  }
  if (result.status === "unsealed") {
    return (
      <span
        title={result.detail}
        className="inline-flex items-center gap-1.5 text-xs font-medium text-ochre"
      >
        <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
        <span>{unsealedText}</span>
      </span>
    );
  }
  return (
    <span
      title={result.detail}
      className="inline-flex items-center gap-1.5 text-xs font-medium text-crimson"
    >
      <AlertCircle className="h-3.5 w-3.5 shrink-0" />
      <span>Verification failed</span>
    </span>
  );
}

function WindowEntryRow({ entry }: { entry: TlogWindowEntryItem }) {
  const isCurve = entry.scope === "curve" && isCurveId(entry.targetId);
  const curveId: CurveId | null = isCurve ? (entry.targetId as CurveId) : null;
  const specialSpec =
    entry.scope === "vault" && isSpecialKeySlug(entry.targetId)
      ? getSpecialKeySpec(entry.targetId)
      : null;
  const effectiveCurveId: CurveId | null = curveId ?? specialSpec?.curveId ?? null;
  const pres = effectiveCurveId ? CURVE_PRESENTATION[effectiveCurveId] : null;
  const curveMeta = curveId ? getCurveMeta(curveId) : null;

  const bucketPath =
    entry.scope === "curve" && entry.utcDate && curveId
      ? `/log/bucket/curve/${entry.utcDate}/${curveId}`
      : specialSpec
        ? `/log/bucket/vault/${specialSpec.slug}`
        : "/log";

  if (entry.leafType === 2) {
    return (
      <div className="border-l-2 border-ochre/70 bg-ochre/[0.06] px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
        <div className="min-w-0 space-y-0.5">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <Lock className="h-3.5 w-3.5 text-ochre shrink-0" />
            <span className="font-medium text-ink">Private quarantined commitment</span>
            <span className="text-ink-muted">·</span>
            <Link to={bucketPath} className="editorial-link text-oxblood">
              {curveMeta?.displayName ?? specialSpec?.name ?? entry.targetId}
              {entry.utcDate ? ` (${entry.utcDate})` : ""}
            </Link>
            <span className="font-mono text-[11px] text-ink-muted tabular">
              leaf #{entry.leafIndex}
            </span>
          </div>
          <div className="font-mono text-[11px] text-ink-muted [overflow-wrap:anywhere]">
            C = {shortHex(entry.contentHashHex, 20, 12)} · handle &amp; signature withheld
          </div>
        </div>
        <div className="flex items-center gap-3 shrink-0 text-[11px] font-mono text-ink-muted tabular">
          {entry.scope === "curve" && <span>{formatDurationMs(entry.solveMs)}</span>}
          <Link to={bucketPath} className="font-sans text-xs text-ink-secondary hover:text-oxblood">
            Bucket →
          </Link>
        </div>
      </div>
    );
  }

  const washStyle = pres
    ? ({
        "--row-wash": pres.rowWash,
        "--row-wash-hover": pres.rowWashHover,
      } as CSSProperties)
    : undefined;

  const proofLink =
    entry.scope === "curve" && entry.submissionId !== null
      ? `/proof/${entry.submissionId}`
      : specialSpec
        ? `/vault/${specialSpec.slug}`
        : null;

  return (
    <div
      style={washStyle}
      className="ledger-specimen-row px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
    >
      <div className="min-w-0 space-y-0.5">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          {effectiveCurveId && pres && (
            <CurveGlyph curveId={effectiveCurveId} color={pres.accent} size={13} />
          )}
          <Link
            to={bucketPath}
            className="font-semibold text-ink hover:text-oxblood transition-colors"
          >
            {curveMeta?.displayName ?? specialSpec?.name ?? entry.targetId}
          </Link>
          {entry.utcDate && (
            <span className="font-mono text-[11px] text-ink-muted tabular">{entry.utcDate}</span>
          )}
          <span className="text-ink-muted">·</span>
          {entry.handle ? (
            <Link
              to={`/solver/${encodeURIComponent(entry.handle)}`}
              className="font-medium text-ink hover:text-oxblood transition-colors"
            >
              {entry.handle}
            </Link>
          ) : (
            <span className="text-ink-secondary">Disclosed entry</span>
          )}
          <span className="font-mono text-[11px] text-ink-muted tabular">
            leaf #{entry.leafIndex}
          </span>
        </div>
        <div className="font-mono text-[11px] text-ink-muted tabular">
          Recorded {formatUtcTimestamp(entry.receivedAtMs)}
          {entry.scope === "curve" ? ` · elapsed ${formatDurationMs(entry.solveMs)}` : ""}
        </div>
      </div>

      <div className="flex items-center gap-3.5 shrink-0 text-xs">
        <Link
          to={bucketPath}
          className="text-ink-secondary hover:text-oxblood transition-colors"
        >
          Curve bucket
        </Link>
        {proofLink && (
          <Link
            to={proofLink}
            className="inline-flex items-center gap-1 font-medium text-oxblood hover:underline"
          >
            <span>{entry.submissionId !== null ? `Proof #${entry.submissionId}` : "Vault"}</span>
            <ArrowRight className="h-3 w-3 shrink-0" />
          </Link>
        )}
      </div>
    </div>
  );
}

export function TransparencyLogPage({ mode }: TransparencyLogPageProps) {
  const params = useParams<{ index?: string; utcDate?: string; curveId?: string; slug?: string }>();
  const navigate = useNavigate();
  const includeScheduled = isStagingEnvironment();
  const today = todayUtcDate();
  const primeCurves = getActivePrimeCurves(today, includeScheduled);
  const pairingCurves = getActivePairingCurves(today, includeScheduled);
  const { copiedKey, copy } = useCopyFeedback(1600);

  // Overview state
  const [status, setStatus] = useState<TlogStatusResponse | null>(null);
  const [landmarks, setLandmarks] = useState<TlogLandmarkSummaryItem[]>([]);
  const [totalLandmarks, setTotalLandmarks] = useState<number>(0);
  const [hasMoreLandmarks, setHasMoreLandmarks] = useState<boolean>(false);
  const [loadingMore, setLoadingMore] = useState<boolean>(false);
  const [jumpDate, setJumpDate] = useState<string>(today);
  const [jumpCurve, setJumpCurve] = useState<CurveId>("ecdlp-36");

  // Detail state
  const [landmark, setLandmark] = useState<TlogLandmarkDetailResponse | null>(null);
  const [bucket, setBucket] = useState<TlogBucketProofResponse | null>(null);

  // Shared loading/error/verification
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [checkingVerify, setCheckingVerify] = useState<boolean>(false);
  const [verifyResult, setVerifyResult] = useState<BrowserTlogVerification | null>(null);

  const loadData = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setError(null);
      setVerifyResult(null);
      setCheckingVerify(false);
      try {
        if (mode === "overview") {
          const [st, lmList] = await Promise.all([
            fetchTlogStatus(signal),
            fetchTlogLandmarks({ limit: 30, offset: 0 }, signal),
          ]);
          if (signal?.aborted) return;
          setStatus(st);
          setLandmarks(lmList.landmarks);
          setTotalLandmarks(lmList.totalLandmarks);
          setHasMoreLandmarks(lmList.hasMore);
          setLandmark(null);
          setBucket(null);
        } else if (mode === "landmark") {
          const idx = Number(params.index);
          if (!Number.isInteger(idx) || idx < 0) {
            setError("Invalid time bucket index.");
            setLandmark(null);
            return;
          }
          const lm = await fetchTlogLandmark(idx, signal);
          if (signal?.aborted) return;
          setLandmark(lm);
          setBucket(null);
          setCheckingVerify(true);
          try {
            const { verifyLandmarkDetailInBrowser } = await import("@/lib/tlogVerify");
            const res = verifyLandmarkDetailInBrowser(lm);
            if (!signal?.aborted) setVerifyResult(res);
          } finally {
            if (!signal?.aborted) setCheckingVerify(false);
          }
        } else if (mode === "curve-bucket") {
          const utcDate = (params.utcDate ?? "").trim();
          const rawCurve = (params.curveId ?? "").trim().toLowerCase();
          if (!/^\d{4}-\d{2}-\d{2}$/.test(utcDate) || !isCurveId(rawCurve)) {
            setError("Invalid curve bucket date or curve identifier.");
            setBucket(null);
            return;
          }
          const b = await fetchTlogCurveBucket(utcDate, rawCurve, undefined, signal);
          if (signal?.aborted) return;
          setBucket(b);
          setLandmark(null);
          setCheckingVerify(true);
          try {
            const { verifyBucketProofInBrowser } = await import("@/lib/tlogVerify");
            const res = verifyBucketProofInBrowser(b);
            if (!signal?.aborted) setVerifyResult(res);
          } finally {
            if (!signal?.aborted) setCheckingVerify(false);
          }
        } else if (mode === "vault-bucket") {
          const rawSlug = (params.slug ?? "").trim().toLowerCase();
          if (!isSpecialKeySlug(rawSlug)) {
            setError("Unknown Vault bucket slug.");
            setBucket(null);
            return;
          }
          const b = await fetchTlogVaultBucket(rawSlug, undefined, signal);
          if (signal?.aborted) return;
          setBucket(b);
          setLandmark(null);
          setCheckingVerify(true);
          try {
            const { verifyBucketProofInBrowser } = await import("@/lib/tlogVerify");
            const res = verifyBucketProofInBrowser(b);
            if (!signal?.aborted) setVerifyResult(res);
          } finally {
            if (!signal?.aborted) setCheckingVerify(false);
          }
        }
      } catch (err) {
        if (signal?.aborted) return;
        setError(err instanceof Error ? err.message : "Failed to load transparency log data.");
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [mode, params.index, params.utcDate, params.curveId, params.slug]
  );

  useEffect(() => {
    const ac = new AbortController();
    void loadData(ac.signal);
    return () => ac.abort();
  }, [loadData]);

  async function handleLoadMoreLandmarks() {
    if (loadingMore || !hasMoreLandmarks) return;
    setLoadingMore(true);
    try {
      const next = await fetchTlogLandmarks({ limit: 30, offset: landmarks.length });
      setLandmarks((prev) => {
        const seen = new Set(prev.map((x) => x.landmarkIndex));
        return [...prev, ...next.landmarks.filter((x) => !seen.has(x.landmarkIndex))];
      });
      setTotalLandmarks(next.totalLandmarks);
      setHasMoreLandmarks(next.hasMore);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load older time buckets.");
    } finally {
      setLoadingMore(false);
    }
  }

  // ---------------------------------------------------------------------------
  // VIEW 1: TIME BUCKET (CHECKPOINT / LANDMARK #k)
  // ---------------------------------------------------------------------------
  if (mode === "landmark") {
    const prevIdx = landmark?.navigation.prevLandmarkIndex ?? null;
    const nextIdx = landmark?.navigation.nextLandmarkIndex ?? null;
    const entries = landmark?.windowEntries ?? [];

    return (
      <main className="mx-auto w-full max-w-[920px] flex-1 px-5 pt-7 sm:px-8 space-y-8">
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
            <Link
              to="/log"
              className="inline-flex items-center gap-1.5 py-1.5 text-ink-secondary hover:text-oxblood transition-colors"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>All time buckets</span>
            </Link>

            <div className="flex items-center gap-x-4">
              {prevIdx !== null ? (
                <Link
                  to={`/log/landmark/${prevIdx}`}
                  className="inline-flex items-center gap-1 py-1.5 text-ink-secondary hover:text-oxblood transition-colors"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  <span>Prev bucket (#{prevIdx})</span>
                </Link>
              ) : (
                <span className="text-ink-muted py-1.5">Genesis bucket</span>
              )}
              {nextIdx !== null && (
                <Link
                  to={`/log/landmark/${nextIdx}`}
                  className="inline-flex items-center gap-1 py-1.5 font-medium text-oxblood hover:underline"
                >
                  <span>Next bucket (#{nextIdx})</span>
                  <ChevronRight className="h-3.5 w-3.5" />
                </Link>
              )}
            </div>
          </div>

          {error && (
            <div className="border-y border-crimson/30 py-4 flex items-center justify-between gap-3 text-sm text-crimson">
              <span>{error}</span>
              <Button variant="outline" size="sm" onClick={() => void loadData()}>
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Retry</span>
              </Button>
            </div>
          )}

          {loading && !landmark ? (
            <div className="space-y-3">
              <div className="h-12 bg-linen/50 animate-pulse rounded-[2px]" />
              <div className="h-32 bg-linen/35 animate-pulse rounded-[2px]" />
            </div>
          ) : landmark ? (
            <>
              <header className="space-y-3">
                <div className="flex flex-wrap items-baseline justify-between gap-3">
                  <div className="space-y-1">
                    <h1 className="font-editorial text-[28px] sm:text-[34px] font-medium tracking-[-0.02em] text-ink leading-[1.08]">
                      Time bucket #{landmark.landmarkIndex}{" "}
                      <span className="italic font-normal text-oxblood text-[22px]">beta</span>
                    </h1>
                    <p className="text-xs text-ink-muted font-mono tabular">
                      Slot {landmark.slotKey} · Sealed {formatUtcTimestamp(landmark.sealedAtMs)}
                    </p>
                  </div>
                  <VerificationBadge checking={checkingVerify} result={verifyResult} />
                </div>

                <dl className="border-y border-ink/12 py-3 grid grid-cols-2 sm:grid-cols-4 gap-x-5 gap-y-2.5 text-xs">
                  <div className="min-w-0">
                    <dt className="text-[11px] text-ink-muted">In this bucket</dt>
                    <dd className="font-mono text-sm font-medium text-ink tabular mt-0.5">
                      {entries.length} {entries.length === 1 ? "entry" : "entries"}
                    </dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-[11px] text-ink-muted">Cumulative log</dt>
                    <dd className="font-mono text-sm text-ink tabular mt-0.5">
                      {landmark.snapshot.totalLeafCount.toLocaleString("en-US")} leaves ·{" "}
                      {landmark.snapshot.dayCount}{" "}
                      {landmark.snapshot.dayCount === 1 ? "day" : "days"}
                    </dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-[11px] text-ink-muted">Signing suite</dt>
                    <dd className="font-mono text-ink mt-0.5 truncate">
                      {landmark.mtl.suite}
                    </dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-[11px] text-ink-muted">drand not-before</dt>
                    <dd className="font-mono text-ink tabular mt-0.5">
                      #{landmark.drand.round.toLocaleString("en-US")}
                    </dd>
                  </div>
                </dl>
              </header>

              {/* Solutions sealed in this time bucket */}
              <section className="space-y-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className="font-editorial text-[22px] font-medium tracking-[-0.015em] text-ink">
                    Solutions in this time bucket
                  </h2>
                  <span className="text-xs text-ink-muted tabular">
                    {entries.length} sealed {entries.length === 1 ? "record" : "records"}
                  </span>
                </div>

                {entries.length === 0 ? (
                  <div className="ledger-status border-oxblood/45 bg-paper-lift/55 text-ink-secondary">
                    No new submission leaves were assigned to time bucket #{landmark.landmarkIndex}.
                  </div>
                ) : (
                  <div className="space-y-[2px]">
                    {entries.map((entry) => (
                      <WindowEntryRow
                        key={`${entry.bucketKey}:${entry.leafIndex}`}
                        entry={entry}
                      />
                    ))}
                  </div>
                )}
              </section>

              {/* Checkpoint cryptographic evidence (booktabs) */}
              <section className="space-y-4 text-xs">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className="font-editorial text-[22px] font-medium tracking-[-0.015em] text-ink">
                    Checkpoint signature &amp; snapshot evidence
                  </h2>
                  <Link
                    to="/protocol#spec-10"
                    className="editorial-link text-xs text-ink-secondary hover:text-oxblood"
                  >
                    Clause 10 specification (beta) →
                  </Link>
                </div>

                <dl className="divide-y divide-ink/12 border-t border-t-ink/24 border-b border-b-ink/12">
                  <div className="py-3 grid grid-cols-1 md:grid-cols-[220px_minmax(0,1fr)] gap-x-6 gap-y-1">
                    <dt className="space-y-0.5 font-sans">
                      <div className="text-ink-muted">ML-DSA-65 signature</div>
                      <div className="font-mono text-[11px] text-ink-faint">
                        {landmark.mtl.suite} · 3,309 B
                      </div>
                    </dt>
                    <dd className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono text-[11px] text-ink [overflow-wrap:anywhere] select-all">
                          {shortHex(landmark.mtl.signatureHex, 48, 24)}
                        </span>
                        <div className="flex items-center gap-x-3">
                          <CopyButton
                            copied={copiedKey === "lm-sig"}
                            onClick={() => copy("lm-sig", landmark.mtl.signatureHex)}
                            label="Copy sig"
                          />
                          <CopyButton
                            copied={copiedKey === "lm-ladder"}
                            onClick={() => copy("lm-ladder", landmark.mtl.signedLadderHex)}
                            label="Copy signed ladder"
                          />
                        </div>
                      </div>
                      {landmark.mtl.condensedSignatureHex && (
                        <div className="pt-1 border-t border-ink/12 flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-muted">
                          <span className="font-mono [overflow-wrap:anywhere]">
                            Condensed MTL proof ({Math.floor(landmark.mtl.condensedSignatureHex.length / 2)} B,{" "}
                            {landmark.mtl.rungCount} {landmark.mtl.rungCount === 1 ? "rung" : "rungs"})
                          </span>
                          <CopyButton
                            copied={copiedKey === "lm-condensed"}
                            onClick={() =>
                              copy("lm-condensed", landmark.mtl.condensedSignatureHex!)
                            }
                            label="Copy proof"
                          />
                        </div>
                      )}
                    </dd>
                  </div>

                  <div className="py-3 grid grid-cols-1 md:grid-cols-[220px_minmax(0,1fr)] gap-x-6 gap-y-1">
                    <dt className="space-y-0.5 font-sans">
                      <div className="text-ink-muted">SEAL public snapshot</div>
                      <div className="font-mono text-[11px] text-ink-faint">
                        SHA-384 / HKDF-SHA384 · 48 B
                      </div>
                    </dt>
                    <dd className="space-y-1.5 min-w-0">
                      <div className="flex items-start justify-between gap-3">
                        <span className="font-mono text-[11px] text-ink [overflow-wrap:anywhere] select-all">
                          {landmark.snapshot.pubSnapshotHex}
                        </span>
                        <CopyButton
                          copied={copiedKey === "lm-snap"}
                          onClick={() => copy("lm-snap", landmark.snapshot.pubSnapshotHex)}
                          label="Copy"
                        />
                      </div>
                      <div className="font-mono text-[11px] text-ink-muted [overflow-wrap:anywhere]">
                        Vault head: {shortHex(landmark.snapshot.vaultHeadHex, 24, 16)}
                      </div>
                    </dd>
                  </div>

                  <div className="py-3 grid grid-cols-1 md:grid-cols-[220px_minmax(0,1fr)] gap-x-6 gap-y-1">
                    <dt className="space-y-0.5 font-sans">
                      <div className="text-ink-muted">Log signing identity</div>
                      <div className="font-mono text-[11px] text-ink-faint">
                        SID (48 B) · ML-DSA-65 pk (1,952 B)
                      </div>
                    </dt>
                    <dd className="space-y-1.5 min-w-0">
                      <div className="flex items-start justify-between gap-3">
                        <span className="font-mono text-[11px] text-ink [overflow-wrap:anywhere] select-all">
                          {landmark.mtl.sidHex}
                        </span>
                        <div className="flex items-center gap-x-3 shrink-0">
                          <CopyButton
                            copied={copiedKey === "lm-sid"}
                            onClick={() => copy("lm-sid", landmark.mtl.sidHex)}
                            label="Copy SID"
                          />
                          <CopyButton
                            copied={copiedKey === "lm-pk"}
                            onClick={() => copy("lm-pk", landmark.mtl.publicKeyHex)}
                            label="Copy pk"
                          />
                        </div>
                      </div>
                    </dd>
                  </div>

                  <div className="py-3 grid grid-cols-1 md:grid-cols-[220px_minmax(0,1fr)] gap-x-6 gap-y-1">
                    <dt className="space-y-0.5 font-sans">
                      <div className="text-ink-muted">drand anchor (not-before)</div>
                      <div className="font-mono text-[11px] text-ink-faint tabular">
                        Round #{landmark.drand.round.toLocaleString("en-US")}
                      </div>
                    </dt>
                    <dd className="space-y-1 min-w-0">
                      <div className="flex items-start justify-between gap-3">
                        <span className="font-mono text-[11px] text-ink [overflow-wrap:anywhere] select-all">
                          {landmark.drand.randomnessHex}
                        </span>
                        <a
                          href={`${DRAND_QUICKNET.endpoints[0]}/public/${landmark.drand.round}`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-[11px] text-oxblood hover:underline shrink-0"
                        >
                          <span>drand.sh</span>
                          <ExternalLink className="h-2.5 w-2.5" />
                        </a>
                      </div>
                    </dd>
                  </div>

                  {landmark.roughtimeAnchors.length > 0 && (
                    <div className="py-3 grid grid-cols-1 md:grid-cols-[220px_minmax(0,1fr)] gap-x-6 gap-y-1">
                      <dt className="space-y-0.5 font-sans">
                        <div className="text-ink-muted">Timestamp attestations</div>
                        <div className="font-mono text-[11px] text-ink-faint">
                          Signed not-after witnesses
                        </div>
                      </dt>
                      <dd className="space-y-1.5 min-w-0">
                        {landmark.roughtimeAnchors.map((a, i) => (
                          <div key={`${a.serverName}-${i}`} className="font-mono text-[11px] text-ink tabular">
                            {a.serverName}: {formatUtcTimestamp(a.midpointSec * 1000)} (±{a.radiusSec}s)
                          </div>
                        ))}
                      </dd>
                    </div>
                  )}
                </dl>
              </section>
            </>
          ) : null}
        </div>
      </main>
    );
  }

  // ---------------------------------------------------------------------------
  // VIEW 2: CURVE OR VAULT SEAL BUCKET
  // ---------------------------------------------------------------------------
  if (mode === "curve-bucket" || mode === "vault-bucket") {
    const isCurve = mode === "curve-bucket";
    const curveId =
      isCurve && bucket && isCurveId(bucket.targetId) ? (bucket.targetId as CurveId) : null;
    const specialSpec =
      !isCurve && bucket && isSpecialKeySlug(bucket.targetId)
        ? getSpecialKeySpec(bucket.targetId)
        : null;
    const effectiveCurveId: CurveId | null = curveId ?? specialSpec?.curveId ?? null;
    const pres = effectiveCurveId ? CURVE_PRESENTATION[effectiveCurveId] : null;
    const curveMeta = curveId ? getCurveMeta(curveId) : null;

    const prevPath = isCurve
      ? bucket?.navigation?.prevUtcDate && curveId
        ? `/log/bucket/curve/${bucket.navigation.prevUtcDate}/${curveId}`
        : null
      : bucket?.navigation?.prevSlug
        ? `/log/bucket/vault/${bucket.navigation.prevSlug}`
        : null;
    const nextPath = isCurve
      ? bucket?.navigation?.nextUtcDate && curveId
        ? `/log/bucket/curve/${bucket.navigation.nextUtcDate}/${curveId}`
        : null
      : bucket?.navigation?.nextSlug
        ? `/log/bucket/vault/${bucket.navigation.nextSlug}`
        : null;

    return (
      <main className="mx-auto w-full max-w-[920px] flex-1 px-5 pt-7 sm:px-8 space-y-8">
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
            <Link
              to="/log"
              className="inline-flex items-center gap-1.5 py-1.5 text-ink-secondary hover:text-oxblood transition-colors"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Transparency log (beta)</span>
            </Link>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              {prevPath && (
                <Link
                  to={prevPath}
                  className="inline-flex items-center gap-1 py-1.5 text-ink-secondary hover:text-oxblood transition-colors"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  <span>{isCurve ? `Prev day (${bucket?.navigation?.prevUtcDate})` : "Prev key"}</span>
                </Link>
              )}
              {nextPath && (
                <Link
                  to={nextPath}
                  className="inline-flex items-center gap-1 py-1.5 text-ink-secondary hover:text-oxblood transition-colors"
                >
                  <span>{isCurve ? `Next day (${bucket?.navigation?.nextUtcDate})` : "Next key"}</span>
                  <ChevronRight className="h-3.5 w-3.5" />
                </Link>
              )}
              {isCurve && curveId && bucket?.utcDate && (
                <Link
                  to={`/curve/${curveId}?date=${bucket.utcDate}`}
                  className="inline-flex items-center gap-1 py-1.5 font-medium text-oxblood hover:underline"
                >
                  <span>Open {curveMeta?.displayName ?? curveId}</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              )}
              {!isCurve && specialSpec && (
                <Link
                  to={`/vault/${specialSpec.slug}`}
                  className="inline-flex items-center gap-1 py-1.5 font-medium text-oxblood hover:underline"
                >
                  <span>Open Vault key</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              )}
            </div>
          </div>

          {error && (
            <div className="border-y border-crimson/30 py-4 flex items-center justify-between gap-3 text-sm text-crimson">
              <span>{error}</span>
              <Button variant="outline" size="sm" onClick={() => void loadData()}>
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Retry</span>
              </Button>
            </div>
          )}

          {loading && !bucket ? (
            <div className="space-y-3">
              <div className="h-12 bg-linen/50 animate-pulse rounded-[2px]" />
              <div className="h-32 bg-linen/35 animate-pulse rounded-[2px]" />
            </div>
          ) : bucket ? (
            <>
              <header className="space-y-3">
                <div className="flex flex-wrap items-baseline justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      {effectiveCurveId && pres && (
                        <CurveGlyph curveId={effectiveCurveId} color={pres.accent} size={16} />
                      )}
                      <h1 className="font-editorial text-[28px] sm:text-[34px] font-medium tracking-[-0.02em] text-ink leading-[1.08]">
                        {curveMeta?.displayName ?? specialSpec?.name ?? bucket.targetId}
                        {bucket.utcDate ? ` · ${formatReadableUtcDate(bucket.utcDate)}` : ""}{" "}
                        <span className="italic font-normal text-oxblood text-[22px]">beta</span>
                      </h1>
                    </div>
                    <p className="text-xs font-mono text-ink-muted">
                      Bucket key: {bucket.bucketKey}
                    </p>
                  </div>
                  <VerificationBadge
                    checking={checkingVerify}
                    result={verifyResult}
                    unsealedText="SEAL head verified (unsealed)"
                  />
                </div>

                <dl className="border-y border-ink/12 py-3 grid grid-cols-2 sm:grid-cols-4 gap-x-5 gap-y-2.5 text-xs">
                  <div className="min-w-0">
                    <dt className="text-[11px] text-ink-muted">Bucket state</dt>
                    <dd className="font-medium text-ink mt-0.5">
                      {bucket.isUnbroken ? (
                        <span className="font-editorial italic text-ink-secondary">
                          Unbroken (0 leaves)
                        </span>
                      ) : (
                        <span className="font-mono tabular">
                          {bucket.leafCount} {bucket.leafCount === 1 ? "leaf" : "leaves"}
                        </span>
                      )}
                    </dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-[11px] text-ink-muted">Latest checkpoint</dt>
                    <dd className="font-mono text-ink mt-0.5">
                      {bucket.landmark ? (
                        <Link
                          to={`/log/landmark/${bucket.landmark.landmarkIndex}`}
                          className="text-oxblood hover:underline"
                        >
                          Time bucket #{bucket.landmark.landmarkIndex} →
                        </Link>
                      ) : (
                        <span className="text-ink-muted">None sealed yet</span>
                      )}
                    </dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-[11px] text-ink-muted">Snapshot total</dt>
                    <dd className="font-mono text-ink tabular mt-0.5">
                      {bucket.snapshot.totalLeafCount.toLocaleString("en-US")} leaves
                    </dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-[11px] text-ink-muted">Protocol</dt>
                    <dd className="font-mono text-ink mt-0.5 truncate">SEAL + ML-DSA-65</dd>
                  </div>
                </dl>
              </header>

              {/* Ordered leaves in this bucket */}
              <section className="space-y-3">
                <h2 className="font-editorial text-[22px] font-medium tracking-[-0.015em] text-ink">
                  Ordered bucket entries
                </h2>

                {bucket.isUnbroken ? (
                  <div className="ledger-status border-moss/60 bg-moss/[0.05] space-y-1 text-ink-body">
                    <div className="font-medium text-ink">
                      Zero-leaf unbroken proof (<code className="font-mono text-[11px]">m_b = 0</code>)
                    </div>
                    <p className="text-xs leading-relaxed">
                      No submissions have been logged in this bucket since the beta transparency
                      log started. Its empty 48-byte SEAL bucket head below commits deterministically
                      into the day head and signed public snapshot.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-[2px]">
                    {bucket.leaves.map((leaf) => {
                      const isQuarantine = leaf.leafType === 2;
                      if (isQuarantine) {
                        return (
                          <div
                            key={leaf.leafIndex}
                            className="border-l-2 border-ochre/70 bg-ochre/[0.06] px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                          >
                            <div className="space-y-0.5 min-w-0">
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                <Lock className="h-3.5 w-3.5 text-ochre shrink-0" />
                                <span className="font-mono text-ink tabular">
                                  Leaf #{leaf.leafIndex}
                                </span>
                                <span className="font-medium text-ink">
                                  Private quarantined commitment
                                </span>
                                {leaf.sealedLandmarkIndex !== null && (
                                  <Link
                                    to={`/log/landmark/${leaf.sealedLandmarkIndex}`}
                                    className="editorial-link text-oxblood"
                                  >
                                    Time bucket #{leaf.sealedLandmarkIndex}
                                  </Link>
                                )}
                              </div>
                              <div className="font-mono text-[11px] text-ink-muted [overflow-wrap:anywhere]">
                                C = {shortHex(leaf.decoded.contentHashHex, 20, 12)} · recorded{" "}
                                {formatUtcTimestamp(leaf.decoded.receivedAtMs)}
                              </div>
                            </div>
                            {isCurve && (
                              <span className="font-mono text-xs text-ink-muted tabular shrink-0">
                                {formatDurationMs(leaf.decoded.solveMs)}
                              </span>
                            )}
                          </div>
                        );
                      }

                      const washStyle = pres
                        ? ({
                            "--row-wash": pres.rowWash,
                            "--row-wash-hover": pres.rowWashHover,
                          } as CSSProperties)
                        : undefined;
                      const proofUrl =
                        isCurve && leaf.submissionId !== null
                          ? `/proof/${leaf.submissionId}`
                          : specialSpec
                            ? `/vault/${specialSpec.slug}`
                            : null;

                      return (
                        <div
                          key={leaf.leafIndex}
                          style={washStyle}
                          className="ledger-specimen-row px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                        >
                          <div className="space-y-0.5 min-w-0">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                              <span className="font-mono text-ink-muted tabular">
                                #{leaf.leafIndex + 1}
                              </span>
                              {leaf.handle ? (
                                <Link
                                  to={`/solver/${encodeURIComponent(leaf.handle)}`}
                                  className="font-semibold text-ink hover:text-oxblood transition-colors"
                                >
                                  {leaf.handle}
                                </Link>
                              ) : (
                                <span className="font-medium text-ink">Verified proof</span>
                              )}
                              {isCurve && (
                                <span className="font-mono text-ink tabular">
                                  {formatDurationMs(leaf.decoded.solveMs)}
                                </span>
                              )}
                              {leaf.sealedLandmarkIndex !== null && (
                                <>
                                  <span className="text-ink-muted">·</span>
                                  <Link
                                    to={`/log/landmark/${leaf.sealedLandmarkIndex}`}
                                    className="editorial-link text-ink-secondary hover:text-oxblood"
                                  >
                                    Time bucket #{leaf.sealedLandmarkIndex}
                                  </Link>
                                </>
                              )}
                            </div>
                            <div className="font-mono text-[11px] text-ink-muted tabular">
                              Recorded {formatUtcTimestamp(leaf.decoded.receivedAtMs)} · hash{" "}
                              {shortHex(leaf.decoded.contentHashHex, 14, 10)}
                            </div>
                          </div>

                          {proofUrl && (
                            <Link
                              to={proofUrl}
                              className="inline-flex items-center gap-1 font-medium text-oxblood hover:underline shrink-0"
                            >
                              <span>
                                {leaf.submissionId !== null
                                  ? `Proof #${leaf.submissionId}`
                                  : "Vault"}
                              </span>
                              <ArrowRight className="h-3 w-3 shrink-0" />
                            </Link>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* Bucket cryptographic evidence */}
              <section className="space-y-3 text-xs">
                <h2 className="font-editorial text-[22px] font-medium tracking-[-0.015em] text-ink">
                  SEAL bucket evidence
                </h2>
                <dl className="divide-y divide-ink/12 border-t border-t-ink/24 border-b border-b-ink/12">
                  <div className="py-3 grid grid-cols-1 md:grid-cols-[220px_minmax(0,1fr)] gap-x-6 gap-y-1">
                    <dt className="text-ink-muted">SEAL bucket head (48 B)</dt>
                    <dd className="flex items-start justify-between gap-3 min-w-0">
                      <span className="font-mono text-[11px] text-ink [overflow-wrap:anywhere] select-all">
                        {bucket.bucketHeadHex}
                      </span>
                      <CopyButton
                        copied={copiedKey === "b-head"}
                        onClick={() => copy("b-head", bucket.bucketHeadHex)}
                      />
                    </dd>
                  </div>
                  {bucket.dayContext && (
                    <div className="py-3 grid grid-cols-1 md:grid-cols-[220px_minmax(0,1fr)] gap-x-6 gap-y-1">
                      <dt className="space-y-0.5">
                        <div className="text-ink-muted">SEAL day head (48 B)</div>
                        <div className="font-mono text-[11px] text-ink-faint tabular">
                          {bucket.dayContext.utcDate} · {bucket.dayContext.dayLeafCount} leaves
                        </div>
                      </dt>
                      <dd className="flex items-start justify-between gap-3 min-w-0">
                        <span className="font-mono text-[11px] text-ink-secondary [overflow-wrap:anywhere] select-all">
                          {bucket.dayContext.dayHeadHex}
                        </span>
                        <CopyButton
                          copied={copiedKey === "d-head"}
                          onClick={() => copy("d-head", bucket.dayContext!.dayHeadHex)}
                        />
                      </dd>
                    </div>
                  )}
                  <div className="py-3 grid grid-cols-1 md:grid-cols-[220px_minmax(0,1fr)] gap-x-6 gap-y-1">
                    <dt className="text-ink-muted">SEAL public snapshot (48 B)</dt>
                    <dd className="flex items-start justify-between gap-3 min-w-0">
                      <span className="font-mono text-[11px] text-ink-secondary [overflow-wrap:anywhere] select-all">
                        {bucket.snapshot.pubSnapshotHex}
                      </span>
                      <CopyButton
                        copied={copiedKey === "s-head"}
                        onClick={() => copy("s-head", bucket.snapshot.pubSnapshotHex)}
                      />
                    </dd>
                  </div>
                </dl>
              </section>
            </>
          ) : null}
        </div>
      </main>
    );
  }

  // ---------------------------------------------------------------------------
  // VIEW 3: TRANSPARENCY LOG OVERVIEW (/log)
  // ---------------------------------------------------------------------------
  return (
    <main className="mx-auto w-full max-w-[920px] flex-1 px-5 pt-7 sm:px-8 space-y-9">
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 py-1.5 text-ink-secondary hover:text-oxblood transition-colors"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back to leaderboard</span>
          </Link>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <Link to="/protocol#spec-10" className="editorial-link text-ink-secondary hover:text-oxblood">
              Clause 10 spec
            </Link>
            <Link to="/protocol#verify-bundle" className="editorial-link text-oxblood">
              Offline verifier →
            </Link>
          </div>
        </div>

        <div className="space-y-1.5">
          <h1 className="font-editorial text-[28px] sm:text-[34px] font-medium tracking-[-0.02em] text-ink leading-[1.08]">
            Ordered transparency log{" "}
            <span className="italic font-normal text-oxblood text-[22px]">beta</span>
          </h1>
          <p className="max-w-[66ch] text-sm leading-relaxed text-ink-secondary">
            Append-only log of accepted submissions organized into per-curve SEAL buckets and
            tapered time-bucket checkpoints signed with{" "}
            <code className="font-mono text-xs text-ink">ML-DSA-65-MTL-SHAKE-192</code>. Beta:
            bucket cadence, wire fields, and signing keys may evolve; downloaded bundles verify
            standalone.
          </p>
        </div>

        {error && (
          <div className="border-y border-crimson/30 py-3.5 flex items-center justify-between gap-3 text-sm text-crimson">
            <span>{error}</span>
            <Button variant="outline" size="sm" onClick={() => void loadData()}>
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Retry</span>
            </Button>
          </div>
        )}

        {status && (
          <dl className="border-y border-ink/12 py-3 grid grid-cols-2 sm:grid-cols-4 gap-x-5 gap-y-2.5 text-xs">
            <div className="min-w-0">
              <dt className="text-[11px] text-ink-muted">Signing suite</dt>
              <dd className="font-mono text-ink mt-0.5 truncate">{status.mtlSuite}</dd>
            </div>
            <div className="min-w-0">
              <dt className="text-[11px] text-ink-muted">Series ID (SID)</dt>
              <dd className="flex items-center gap-1.5 mt-0.5 min-w-0">
                <span className="font-mono text-ink truncate">
                  {status.sidHex ? shortHex(status.sidHex, 8, 6) : "Unconfigured"}
                </span>
                {status.sidHex && (
                  <CopyButton
                    copied={copiedKey === "sid"}
                    onClick={() => copy("sid", status.sidHex!)}
                    label="Copy"
                    ariaLabel="Copy Series ID"
                  />
                )}
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-[11px] text-ink-muted">Logged entries</dt>
              <dd className="font-mono text-ink tabular mt-0.5">
                {status.totalLeaves.toLocaleString("en-US")}
                {status.unsealedLeaves > 0 ? ` (${status.unsealedLeaves} queued)` : ""}
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-[11px] text-ink-muted">Sealed time buckets</dt>
              <dd className="font-mono text-ink tabular mt-0.5">
                {(status.totalLandmarks ?? totalLandmarks).toLocaleString("en-US")}
              </dd>
            </div>
          </dl>
        )}
      </section>

      {/* Sealed time buckets */}
      <section className="space-y-3.5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-editorial text-[22px] font-medium tracking-[-0.015em] text-ink">
            Sealed time buckets
          </h2>
          {status?.mlDsaPublicKeyHex && (
            <CopyButton
              copied={copiedKey === "log-pk"}
              onClick={() => copy("log-pk", status.mlDsaPublicKeyHex!)}
              label="Copy ML-DSA-65 public key"
              copiedLabel="Copied public key"
            />
          )}
        </div>

        {loading && landmarks.length === 0 ? (
          <div className="h-32 bg-linen/40 animate-pulse rounded-[2px]" />
        ) : landmarks.length === 0 ? (
          <div className="ledger-status border-oxblood/45 bg-paper-lift/55 text-ink-secondary space-y-1">
            <div className="font-medium text-ink">Waiting for the first sealed time bucket</div>
            <p className="text-xs leading-relaxed">
              Empty windows emit no checkpoint. As soon as new submissions arrive after the beta
              log launch (2026-12-10 22:59 UTC) and the next tapered slot seals, each signed time
              bucket will appear here with forward and back navigation.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="sm:overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs border-t border-t-ink/24 border-b border-b-ink/12">
                <thead>
                  <tr className="border-b border-ink/18 text-[11px] text-ink-muted">
                    <th scope="col" className="py-2 pr-3 font-medium">Bucket</th>
                    <th scope="col" className="py-2 pr-3 font-medium">UTC window</th>
                    <th scope="col" className="hidden sm:table-cell py-2 pr-3 font-medium">Sealed</th>
                    <th scope="col" className="py-2 pr-3 font-medium text-right">Solutions</th>
                    <th scope="col" className="hidden sm:table-cell py-2 pr-3 font-medium text-right">Total</th>
                    <th scope="col" className="py-2 font-medium text-right">Inspect</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ink/12">
                  {landmarks.map((lm) => (
                    <tr
                      key={lm.landmarkIndex}
                      className="hover:bg-paper-lift/70 transition-colors"
                    >
                      <td className="py-2.5 pr-3 font-mono font-medium text-ink tabular">
                        <Link
                          to={`/log/landmark/${lm.landmarkIndex}`}
                          className="hover:text-oxblood"
                        >
                          #{lm.landmarkIndex}
                        </Link>
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-ink-body tabular">
                        {lm.slotKey}
                      </td>
                      <td className="hidden sm:table-cell py-2.5 pr-3 font-mono text-ink-muted tabular">
                        {formatUtcTimestamp(lm.sealedAtMs)}
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-ink tabular text-right">
                        {lm.windowLeafCount}
                        {lm.windowQuarantineCount > 0
                          ? ` (${lm.windowQuarantineCount} private)`
                          : ""}
                      </td>
                      <td className="hidden sm:table-cell py-2.5 pr-3 font-mono text-ink-muted tabular text-right">
                        {lm.totalLeafCount.toLocaleString("en-US")}
                      </td>
                      <td className="py-2.5 text-right">
                        <Link
                          to={`/log/landmark/${lm.landmarkIndex}`}
                          className="inline-flex items-center gap-1 font-medium text-oxblood hover:underline"
                        >
                          <span>Open</span>
                          <ArrowRight className="h-3 w-3" />
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {hasMoreLandmarks && (
              <div className="flex justify-center pt-1">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={loadingMore}
                  onClick={() => void handleLoadMoreLandmarks()}
                >
                  {loadingMore ? "Loading older buckets…" : "Load older time buckets"}
                </Button>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Inspect any curve or Vault SEAL bucket directly */}
      <section className="border-t border-ink/12 pt-6 space-y-4">
        <div className="space-y-1">
          <h2 className="font-editorial text-[22px] font-medium tracking-[-0.015em] text-ink">
            Inspect a curve or Vault bucket
          </h2>
          <p className="text-xs text-ink-secondary">
            Every daily curve and Vault key has its own ordered SEAL bucket, verifiable for both
            disclosed solutions and zero-leaf unbroken state.
          </p>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            navigate(`/log/bucket/curve/${jumpDate}/${jumpCurve}`);
          }}
          className="flex flex-wrap items-end gap-3 text-xs"
        >
          <label className="space-y-1">
            <span className="block text-[11px] text-ink-muted">UTC date</span>
            <input
              type="date"
              value={jumpDate}
              min={DRAND_QUICKNET.minContestDate}
              max={today}
              onChange={(e) => setJumpDate(e.target.value)}
              className="h-8 rounded-[2px] border border-ink/18 bg-paper-lift px-2.5 text-xs font-mono text-ink hover:border-ink/35 focus:border-oxblood focus:outline-none"
            />
          </label>

          <label className="space-y-1">
            <span className="block text-[11px] text-ink-muted">Curve</span>
            <div className="relative">
              <select
                value={jumpCurve}
                onChange={(e) => {
                  if (isCurveId(e.target.value)) setJumpCurve(e.target.value);
                }}
                className="h-8 appearance-none rounded-[2px] border border-ink/18 bg-paper-lift pl-2.5 pr-7 text-xs font-medium text-ink transition-colors hover:border-ink/35 focus:border-oxblood focus:outline-none"
              >
                <optgroup label="Prime & extension curves">
                  {primeCurves.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.displayName}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Pairing-friendly curves">
                  {pairingCurves.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.displayName}
                    </option>
                  ))}
                </optgroup>
              </select>
              <ChevronDown className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-ink-muted" />
            </div>
          </label>

          <Button type="submit" variant="outline" size="sm" className="h-8">
            <span>Open curve bucket</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </Button>
        </form>

        <div className="pt-1 space-y-1.5">
          <div className="text-[11px] text-ink-muted">Vault buckets ({SPECIAL_KEYS.length})</div>
          <div className="flex flex-wrap gap-x-3.5 gap-y-1.5 text-xs">
            {SPECIAL_KEYS.map((spec) => (
              <Link
                key={spec.slug}
                to={`/log/bucket/vault/${spec.slug}`}
                className="editorial-link text-ink-secondary hover:text-oxblood"
              >
                {spec.name}
              </Link>
            ))}
          </div>
        </div>
      </section>
    </main>
  );
}
