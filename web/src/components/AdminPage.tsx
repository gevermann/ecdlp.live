import { Fragment, useCallback, useEffect, useState } from "react";
import { Link } from "react-router";
import {
  AlertCircle,
  ArrowLeft,
  ArrowUpRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  Lock,
  LogOut,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { AdminPendingQueue } from "@/components/AdminPendingQueue";
import {
  deleteAdminSubmission,
  fetchAdminPending,
  fetchAdminSubmissions,
  fetchAdminXPosts,
  postAdminXAnnouncement,
  retryAdminXPost,
  type AdminPendingItem,
  type AdminPendingListResponse,
  type AdminSubmissionsResponse,
  type AdminXPostsResponse,
} from "@/lib/api";
import { cn, formatDurationMs, middleTruncate } from "@/lib/format";
import { useCopyFeedback } from "@/lib/useCopyFeedback";
import { useProofAudit } from "@/lib/useProofAudit";
import { ALL_CURVES, getActiveCurves, isCurveActiveOnDate, todayUtcDate, type CurveId } from "@worker/curves";

const SESSION_KEY = "ecdlp_admin_token";

function estimateXWeightedLength(text: string): number {
  const urlRe = /https?:\/\/\S+/g;
  let total = 0;
  let last = 0;
  const countSeg = (seg: string) => {
    let n = 0;
    for (const ch of seg) {
      const cp = ch.codePointAt(0) ?? 0;
      n +=
        cp <= 0x10ff ||
        (cp >= 0x2000 && cp <= 0x200d) ||
        (cp >= 0x2010 && cp <= 0x201f) ||
        (cp >= 0x2032 && cp <= 0x2037)
          ? 1
          : 2;
    }
    return n;
  };
  for (const m of text.matchAll(urlRe)) {
    const idx = m.index ?? 0;
    total += countSeg(text.slice(last, idx)) + 23;
    last = idx + m[0].length;
  }
  return total + countSeg(text.slice(last));
}

export function AdminPage() {
  const [tokenInput, setTokenInput] = useState("");
  const [activeToken, setActiveToken] = useState<string>(
    () => sessionStorage.getItem(SESSION_KEY) ?? ""
  );
  const [authError, setAuthError] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(false);

  const [data, setData] = useState<AdminSubmissionsResponse | null>(null);
  const [pendingData, setPendingData] = useState<AdminPendingListResponse | null>(null);
  const [rejectedItems, setRejectedItems] = useState<AdminPendingItem[]>([]);
  const [xData, setXData] = useState<AdminXPostsResponse | null>(null);
  const [xDraft, setXDraft] = useState<string>("");
  const [xBusy, setXBusy] = useState<boolean>(false);
  const [xNotice, setXNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [retryingXId, setRetryingXId] = useState<number | null>(null);
  const [curveFilter, setCurveFilter] = useState<CurveId | "all">("all");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [appliedQuery, setAppliedQuery] = useState<string>("");

  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const { copiedKey, copy: copyText } = useCopyFeedback(1300);
  const { auditState, verifyProof: handleReverify } = useProofAudit();

  const loadSubmissions = useCallback(
    async (tok: string, curve: CurveId | "all", q: string) => {
      if (!tok) return;
      setLoading(true);
      setAuthError(null);
      try {
        const [res, xRes, pendRes, rejRes] = await Promise.all([
          fetchAdminSubmissions(tok, { curve, q, limit: 200 }),
          fetchAdminXPosts(tok, 40).catch(() => null),
          fetchAdminPending(tok, "pending_validation", 100).catch(() => null),
          fetchAdminPending(tok, "rejected", 30).catch(() => null),
        ]);
        setData(res);
        setPendingData(pendRes);
        setRejectedItems(rejRes?.items ?? []);
        if (xRes) {
          setXData(xRes);
          setXDraft((prev) => (prev.trim().length === 0 ? xRes.upcomingDraft : prev));
        }
        sessionStorage.setItem(SESSION_KEY, tok);
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Authentication failed";
        setAuthError(msg);
        if (msg.toLowerCase().includes("unauthorized") || msg.includes("401")) {
          sessionStorage.removeItem(SESSION_KEY);
          setActiveToken("");
          setData(null);
        }
      } finally {
        setLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    if (activeToken) {
      void loadSubmissions(activeToken, curveFilter, appliedQuery);
    }
  }, [activeToken, curveFilter, appliedQuery, loadSubmissions]);

  function handleUnlock(e: React.FormEvent) {
    e.preventDefault();
    const cleaned = tokenInput.trim();
    if (!cleaned) return;
    setActiveToken(cleaned);
    setTokenInput("");
  }

  function handleLock() {
    sessionStorage.removeItem(SESSION_KEY);
    setActiveToken("");
    setData(null);
    setPendingData(null);
    setRejectedItems([]);
    setXData(null);
    setXDraft("");
    setXNotice(null);
    setAuthError(null);
    setExpandedId(null);
    setConfirmDeleteId(null);
  }

  async function handlePostXAnnouncement(e: React.FormEvent) {
    e.preventDefault();
    if (!activeToken || !xDraft.trim()) return;
    setXBusy(true);
    setXNotice(null);
    try {
      const res = await postAdminXAnnouncement(activeToken, {
        text: xDraft.trim(),
        kind: "upcoming",
      });
      const tweetId = res.result?.tweetId;
      setXNotice({
        kind: "ok",
        text: tweetId ? `Posted to X (tweet #${tweetId}).` : "Post processed.",
      });
      setXDraft("");
      const refreshed = await fetchAdminXPosts(activeToken, 40);
      setXData(refreshed);
    } catch (err) {
      setXNotice({
        kind: "err",
        text: err instanceof Error ? err.message : "Failed to publish X post",
      });
    } finally {
      setXBusy(false);
    }
  }

  async function handleRetryX(postId: number) {
    if (!activeToken) return;
    setRetryingXId(postId);
    setXNotice(null);
    try {
      const res = await retryAdminXPost(activeToken, postId);
      setXNotice({
        kind: "ok",
        text: `Published post #${postId} to X (tweet #${res.post.tweetId ?? "ok"}).`,
      });
      const refreshed = await fetchAdminXPosts(activeToken, 40);
      setXData(refreshed);
    } catch (err) {
      setXNotice({
        kind: "err",
        text: err instanceof Error ? err.message : `Retry failed for post #${postId}`,
      });
    } finally {
      setRetryingXId(null);
    }
  }

  async function handleDelete(id: number) {
    if (!activeToken) return;
    setDeletingId(id);
    try {
      await deleteAdminSubmission(activeToken, id);
      setConfirmDeleteId(null);
      if (expandedId === id) setExpandedId(null);
      await loadSubmissions(activeToken, curveFilter, appliedQuery);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Delete failed");
    } finally {
      setDeletingId(null);
    }
  }

  function exportJson() {
    if (!data) return;
    const blob = new Blob([JSON.stringify(data, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `ecdlp-submissions-${new Date().toISOString().slice(0, 19).replace(/:/g, "-")}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  if (!activeToken || (!data && !loading)) {
    return (
      <main className="mx-auto flex w-full max-w-[1060px] flex-1 flex-col items-center justify-center px-5 py-16 sm:px-8">
        <div className="w-full max-w-md border-t border-b border-ink/15 py-8 space-y-6">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h1 className="font-editorial text-[28px] font-medium tracking-[-0.02em] text-ink">
                Submissions admin
              </h1>
              <p className="mt-1 text-xs text-ink-subtle">
                Protected by Worker secret <code className="font-mono text-ink">ADMIN_TOKEN</code>
              </p>
            </div>
            <Link
              to="/"
              className="editorial-link text-xs text-ink-subtle"
            >
              Back
            </Link>
          </div>

          <form onSubmit={handleUnlock} className="space-y-3.5">
            <div className="space-y-1">
              <label htmlFor="admin-token-input" className="text-xs text-ink-subtle">
                Admin bearer token
              </label>
              <input
                id="admin-token-input"
                type="password"
                value={tokenInput}
                onChange={(e) => setTokenInput(e.target.value)}
                placeholder="Enter ADMIN_TOKEN…"
                autoComplete="current-password"
                className="w-full h-10 rounded-[3px] border border-ink/20 bg-paper-lift px-3 font-mono text-sm text-ink placeholder:text-ink-faint focus:border-oxblood outline-none"
              />
            </div>

            {authError && (
              <div className="text-xs text-crimson flex items-start gap-2">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{authError}</span>
              </div>
            )}

            <Button
              type="submit"
              variant="primary"
              size="lg"
              className="w-full"
              disabled={loading || tokenInput.trim().length === 0}
            >
              <Lock className="h-4 w-4" />
              <span>{loading ? "Authenticating…" : "Unlock admin view"}</span>
            </Button>
          </form>

          <p className="text-[11px] leading-relaxed text-ink-faint">
            Stored only in <code className="font-mono">sessionStorage</code> for this tab and verified server-side via constant-time SHA-256 comparison.
          </p>
        </div>
      </main>
    );
  }

  const summary = data?.summary;
  const rows = data?.submissions ?? [];

  return (
    <main className="mx-auto w-full max-w-[1060px] flex-1 px-5 pt-8 sm:px-8 space-y-8">
      <section className="flex flex-wrap items-end justify-between gap-4 border-b border-ink/15 pb-5">
        <div className="space-y-1">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-xs text-ink-subtle hover:text-oxblood"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back to leaderboard</span>
          </Link>
          <h1 className="font-editorial text-[28px] sm:text-[34px] font-medium tracking-[-0.02em] text-ink leading-tight">
            Submissions admin
          </h1>
          <p className="text-xs text-ink-subtle">
            Verified proof telemetry (IP, geo, ASN, CF-Ray, User-Agent) plus privacy-preserving numerical failure counts.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={loading}
            onClick={() => void loadSubmissions(activeToken, curveFilter, appliedQuery)}
          >
            <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} />
            <span>Refresh</span>
          </Button>
          <Button variant="outline" size="sm" disabled={!data} onClick={exportJson}>
            <Download className="h-3.5 w-3.5" />
            <span>Export JSON</span>
          </Button>
          <Button variant="danger" size="sm" onClick={handleLock}>
            <LogOut className="h-3.5 w-3.5" />
            <span>Lock</span>
          </Button>
        </div>
      </section>

      {/* Pending Offline Validation Queue (top priority above metrics & accepted ledger) */}
      <AdminPendingQueue
        token={activeToken}
        pendingData={pendingData}
        rejectedItems={rejectedItems}
        onActionComplete={() => loadSubmissions(activeToken, curveFilter, appliedQuery)}
      />

      {/* Summary metrics */}
      <section className="space-y-4">
        <dl className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-6 border-b border-ink/12 pb-6">
          {[
            { label: "Pending review", val: pendingData?.counts.pending ?? summary?.pendingValidationCount ?? 0 },
            { label: "Verified proofs", val: summary?.totalSubmissions ?? 0 },
            { label: "Unique handles", val: summary?.uniqueHandles ?? 0 },
            { label: "Unique IPs", val: summary?.uniqueIps ?? 0 },
            { label: "Countries", val: summary?.distinctCountries ?? 0 },
            { label: "Curves broken", val: `${summary?.curvesBroken ?? 0}/${getActiveCurves(todayUtcDate()).length}` },
            { label: "Failed attempts", val: summary?.totalFailedAttempts ?? 0 },
          ].map((tile) => (
            <div key={tile.label}>
              <dt className="text-xs text-ink-faint">
                {tile.label}
              </dt>
              <dd className="mt-1 font-mono text-xl font-medium tabular text-ink">
                {tile.val}
              </dd>
            </div>
          ))}
        </dl>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-subtle">
          <span>
            Failed attempts record <strong className="font-medium text-ink">numerical counts only</strong>. Zero failed IPs or rejected payloads are persisted.
          </span>
          <div className="flex flex-wrap items-center gap-3 font-mono text-[11px]">
            {summary && Object.keys(summary.failedByReason).length > 0 ? (
              Object.entries(summary.failedByReason).map(([reason, count]) => (
                <span key={reason} className="text-ink-subtle tabular">
                  {reason}: <strong className="text-ink">{count}</strong>
                </span>
              ))
            ) : (
              <span className="text-ink-faint">0 rejected attempts</span>
            )}
          </div>
        </div>
      </section>

      {authError && (
        <p className="text-xs text-crimson">{authError}</p>
      )}

      {/* Filter & Table */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink/15 pb-3">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-xs">
            <button
              type="button"
              onClick={() => setCurveFilter("all")}
              className={cn(
                "cursor-pointer",
                curveFilter === "all"
                  ? "text-oxblood font-medium underline underline-offset-4"
                  : "text-ink-faint hover:text-ink"
              )}
            >
              all
            </button>
            {ALL_CURVES.map((c) => {
              const upcoming = !isCurveActiveOnDate(c, todayUtcDate());
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setCurveFilter(c.id)}
                  title={upcoming ? `Scheduled to launch ${c.startDate} 00:00 UTC` : undefined}
                  className={cn(
                    "cursor-pointer whitespace-nowrap",
                    curveFilter === c.id
                      ? "text-oxblood font-medium underline underline-offset-4"
                      : upcoming
                        ? "text-ink-faint/60 hover:text-ink"
                        : "text-ink-faint hover:text-ink"
                  )}
                >
                  {c.displayName.split(" ")[0]}
                  {upcoming && c.startDate ? ` (${c.startDate.slice(5)})` : ""}
                </button>
              );
            })}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              setAppliedQuery(searchQuery);
            }}
            className="flex items-center gap-2"
          >
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-ink-faint absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search handle, IP, country, ASN…"
                className="h-8 w-56 rounded-[3px] border border-ink/20 bg-paper-lift pl-8 pr-2.5 font-mono text-xs text-ink placeholder:text-ink-faint focus:border-oxblood outline-none"
              />
            </div>
            <Button type="submit" variant="secondary" size="sm">
              Filter
            </Button>
            {appliedQuery && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery("");
                  setAppliedQuery("");
                }}
                className="editorial-link text-xs text-ink-subtle cursor-pointer"
              >
                Clear
              </button>
            )}
          </form>
        </div>

        {loading && !data ? (
          <p className="py-8 text-xs text-ink-faint">Loading submissions…</p>
        ) : rows.length === 0 ? (
          <p className="py-8 text-sm text-ink-faint">No matching submissions recorded.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-ink/15 text-[11px] text-ink-faint">
                  <th className="py-2 pr-2 font-normal">ID</th>
                  <th className="py-2 px-3 font-normal">Handle / Curve</th>
                  <th className="py-2 px-3 font-normal">Submitted (UTC)</th>
                  <th className="py-2 px-3 font-normal">IP &amp; Geo</th>
                  <th className="py-2 px-3 font-normal">Network</th>
                  <th className="py-2 pl-3 text-right font-normal">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink/10">
                {rows.map((row) => {
                  const isExpanded = expandedId === row.id;
                  const audit = auditState[row.id];
                  const geo = [row.submitter.city, row.submitter.region, row.submitter.country]
                    .filter(Boolean)
                    .join(", ");
                  const submittedIso = new Date(row.verifiedAtMs)
                    .toISOString()
                    .replace("T", " ")
                    .slice(0, 19);

                  return (
                    <Fragment key={row.id}>
                      <tr className={cn("hover:bg-linen/40", isExpanded && "bg-linen/50")}>
                        <td className="py-3 pr-2 font-mono text-ink-faint tabular">#{row.id}</td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <div className="font-mono font-medium text-ink">{row.handle}</div>
                          <div className="font-mono text-[11px] text-oxblood">
                            {row.curveId} · #{row.round}
                          </div>
                        </td>
                        <td className="py-3 px-3 font-mono whitespace-nowrap tabular">
                          <div className="text-ink">{submittedIso}</div>
                          <div className="text-[11px] text-moss">
                            +{formatDurationMs(row.solveMs)}
                          </div>
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <div className="font-mono text-ink">
                            {row.submitter.ip ?? <span className="text-ink-faint">-</span>}
                          </div>
                          <div className="text-[11px] text-ink-subtle">{geo || "-"}</div>
                        </td>
                        <td className="py-3 px-3 max-w-[200px]">
                          <div className="font-mono text-ink truncate">
                            {row.submitter.asn ? `AS${row.submitter.asn}` : "-"}
                            {row.submitter.asOrg ? ` · ${row.submitter.asOrg}` : ""}
                          </div>
                          <div className="font-mono text-[11px] text-ink-faint truncate">
                            {row.submitter.colo ? `colo ${row.submitter.colo}` : "-"}
                          </div>
                        </td>
                        <td className="py-3 pl-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setExpandedId(isExpanded ? null : row.id)}
                              className="inline-flex items-center gap-1 editorial-link text-xs text-ink-subtle cursor-pointer"
                            >
                              <span>Details</span>
                              {isExpanded ? (
                                <ChevronUp className="h-3 w-3" />
                              ) : (
                                <ChevronDown className="h-3 w-3" />
                              )}
                            </button>

                            {audit?.status === "valid" ? (
                              <span className="inline-flex items-center gap-1 font-mono text-[11px] text-moss">
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                OK
                              </span>
                            ) : (
                              <button
                                type="button"
                                disabled={audit?.status === "checking" || !row.beaconRandomnessHex}
                                onClick={() => void handleReverify(row)}
                                title="Re-verify proof in browser"
                                className="text-ink-faint hover:text-moss cursor-pointer"
                              >
                                <ShieldCheck className="h-3.5 w-3.5" />
                              </button>
                            )}

                            {confirmDeleteId === row.id ? (
                              <span className="inline-flex items-center gap-1.5">
                                <Button
                                  variant="danger"
                                  size="sm"
                                  disabled={deletingId === row.id}
                                  onClick={() => void handleDelete(row.id)}
                                >
                                  {deletingId === row.id ? "…" : "Delete"}
                                </Button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="text-xs text-ink-faint hover:text-ink cursor-pointer"
                                >
                                  Cancel
                                </button>
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(row.id)}
                                title="Delete submission"
                                className="text-ink-faint hover:text-crimson cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>

                      {isExpanded && (
                        <tr className="bg-paper-lift">
                          <td colSpan={6} className="px-4 py-4 border-t border-ink/10">
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-xs">
                              <dl className="grid grid-cols-[115px_minmax(0,1fr)] gap-y-1.5 gap-x-3 font-mono text-[11px]">
                                <dt className="text-ink-faint">Client IP</dt>
                                <dd className="text-ink flex items-center gap-2">
                                  <span>{row.submitter.ip ?? "-"}</span>
                                  {row.submitter.ip && (
                                    <button
                                      type="button"
                                      onClick={() => copyText(`ip-${row.id}`, row.submitter.ip!)}
                                      className="text-ink-faint hover:text-oxblood cursor-pointer"
                                    >
                                      {copiedKey === `ip-${row.id}` ? (
                                        <Check className="h-3 w-3 text-moss" />
                                      ) : (
                                        <Copy className="h-3 w-3" />
                                      )}
                                    </button>
                                  )}
                                </dd>
                                <dt className="text-ink-faint">Location</dt>
                                <dd className="text-ink">{geo || "-"}</dd>
                                <dt className="text-ink-faint">ASN / Org</dt>
                                <dd className="text-ink">
                                  {row.submitter.asn ? `AS${row.submitter.asn}` : "-"}
                                  {row.submitter.asOrg ? ` · ${row.submitter.asOrg}` : ""}
                                </dd>
                                <dt className="text-ink-faint">Edge / TLS</dt>
                                <dd className="text-ink">
                                  {row.submitter.colo ?? "-"} · {row.submitter.tls ?? "-"}
                                </dd>
                                <dt className="text-ink-faint">CF-Ray</dt>
                                <dd className="text-ink [overflow-wrap:anywhere]">
                                  {row.submitter.rayId ?? "-"}
                                </dd>
                                <dt className="text-ink-faint">User-Agent</dt>
                                <dd className="text-ink-subtle [overflow-wrap:anywhere]">
                                  {row.submitter.userAgent ?? "-"}
                                </dd>
                              </dl>

                              <dl className="grid grid-cols-[115px_minmax(0,1fr)] gap-y-1.5 gap-x-3 font-mono text-[11px]">
                                <dt className="text-ink-faint">Verified By</dt>
                                <dd className="text-ink">{row.verifiedBy ?? "server"}</dd>
                                <dt className="text-ink-faint">Elapsed (UTC)</dt>
                                <dd className="text-moss tabular">
                                  {formatDurationMs(row.solveMs)} ({row.solveMs} ms)
                                </dd>
                                <dt className="text-ink-faint">Compute (self-reported)</dt>
                                <dd className="text-ink tabular">
                                  {row.computeMs !== null
                                    ? `${formatDurationMs(row.computeMs)} (${row.computeMs} ms)`
                                    : "-"}
                                </dd>
                                <dt className="text-ink-faint">Client Meta</dt>
                                <dd className="text-ink-subtle [overflow-wrap:anywhere]">
                                  {row.clientMeta ?? "-"}
                                </dd>
                                <dt className="text-ink-faint">Public Key Q</dt>
                                <dd className="text-ink-subtle [overflow-wrap:anywhere]">
                                  {row.publicKeyHex}
                                </dd>
                                <dt className="text-ink-faint">Signature Hex</dt>
                                <dd className="text-ink [overflow-wrap:anywhere]">
                                  <span>{middleTruncate(row.signatureHex, 20, 14)}</span>
                                  <button
                                    type="button"
                                    onClick={() => copyText(`sig-${row.id}`, row.signatureHex)}
                                    className="ml-2 editorial-link text-oxblood cursor-pointer"
                                  >
                                    {copiedKey === `sig-${row.id}` ? "Copied" : "Copy"}
                                  </button>
                                </dd>
                              </dl>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* X (Twitter) automation outbox & upcoming challenge composer */}
      {xData && (
        <section className="space-y-5 border-t border-ink/15 pt-7 pb-10">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="font-editorial text-[20px] font-medium tracking-[-0.015em] text-ink">
                  X automation &amp; upcoming announcements
                </h2>
                <span
                  className={cn(
                    "inline-flex items-center rounded-[2px] border px-2 py-0.5 font-mono text-[11px]",
                    xData.config.enabled && xData.config.credentialsConfigured
                      ? "border-moss/35 bg-moss/10 text-moss"
                      : "border-ochre/35 bg-ochre/10 text-ochre"
                  )}
                >
                  {xData.config.enabled && xData.config.credentialsConfigured
                    ? `Live${xData.config.handle ? ` (@${xData.config.handle})` : ""}${xData.config.authMode === "oauth2" ? " · OAuth 2.0" : xData.config.authMode === "oauth1" ? " · OAuth 1.0a" : ""}`
                    : !xData.config.enabled
                      ? `Paused (X_POSTING_ENABLED=false · ${xData.config.environment})`
                      : "Missing X credentials"}
                </span>
              </div>
              <p className="text-xs text-ink-subtle">
                Auto-posts daily 00:00 UTC drops (always ahead of solve alerts), first-ever breaks, daily first solves for curves with &ge;10m records, and all-time records below 60-bit effective security. In-browser curves are muted; &ge;60-bit curves (SS-384, Curve125, BN-128, P-160+) and production canaries queue here for independent verification before posting.
              </p>
            </div>

            <div className="font-mono text-xs text-ink-subtle tabular">
              30d posts:{" "}
              <strong className="text-ink">
                {xData.monthlyPostedCount}/{xData.monthlyLimit}
              </strong>{" "}
              (Free tier)
            </div>
          </div>

          <form
            onSubmit={handlePostXAnnouncement}
            className="border-y border-ink/12 bg-paper-lift/55 px-4 py-4 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <label htmlFor="admin-x-composer" className="font-medium text-ink">
                Upcoming challenge / announcement composer
              </label>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setXDraft(xData.upcomingDraft)}
                  className="editorial-link text-[11.5px] text-oxblood cursor-pointer"
                >
                  Load next 00:00 UTC drop draft
                </button>
                <span
                  className={cn(
                    "font-mono text-[11px] tabular",
                    estimateXWeightedLength(xDraft) > 280 ? "text-crimson font-semibold" : "text-ink-faint"
                  )}
                >
                  {estimateXWeightedLength(xDraft)} / 280
                </span>
              </div>
            </div>

            <textarea
              id="admin-x-composer"
              rows={4}
              value={xDraft}
              onChange={(e) => setXDraft(e.target.value)}
              placeholder="Write an upcoming challenge teaser or launch announcement…"
              className="w-full rounded-[3px] border border-ink/20 bg-paper/60 p-3 font-mono text-xs text-ink placeholder:text-ink-faint focus:border-oxblood outline-none"
            />

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="text-[11px] text-ink-subtle">
                {xData.config.enabled && xData.config.credentialsConfigured
                  ? `Publishes immediately via X API v2 (${xData.config.authMode === "oauth2" ? "OAuth 2.0 with auto-refresh" : "OAuth 1.0a"}).`
                  : "Configure X OAuth 2.0 or OAuth 1.0a secrets and set X_POSTING_ENABLED=\"true\" to enable publishing."}
              </div>
              <Button
                type="submit"
                variant="primary"
                size="sm"
                disabled={
                  xBusy ||
                  !xData.config.enabled ||
                  !xData.config.credentialsConfigured ||
                  xDraft.trim().length === 0 ||
                  estimateXWeightedLength(xDraft) > 280
                }
              >
                <Send className="h-3.5 w-3.5" />
                <span>{xBusy ? "Publishing…" : "Post to X"}</span>
              </Button>
            </div>

            {xNotice && (
              <div
                className={cn(
                  "text-xs pt-1",
                  xNotice.kind === "ok" ? "text-moss" : "text-crimson"
                )}
              >
                {xNotice.text}
              </div>
            )}
          </form>

          <div className="space-y-2">
            <div className="text-xs font-medium text-ink">
              Recent X outbox ({xData.posts.length})
            </div>
            {xData.posts.length === 0 ? (
              <div className="py-6 text-center text-xs text-ink-faint border-y border-ink/12">
                No X events recorded yet. Verified first solves, records, and daily drops will appear here.
              </div>
            ) : (
              <div className="overflow-x-auto border-y border-ink/14">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-ink/12 text-[11px] text-ink-faint">
                      <th className="py-2 pr-3 font-normal">Event</th>
                      <th className="py-2 px-3 font-normal">Status</th>
                      <th className="py-2 px-3 font-normal">Post text</th>
                      <th className="py-2 pl-3 text-right font-normal">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-ink/10">
                    {xData.posts.map((post) => {
                      const tweetUrl = post.tweetId
                        ? xData.config.handle
                          ? `https://x.com/${xData.config.handle}/status/${post.tweetId}`
                          : `https://x.com/i/web/status/${post.tweetId}`
                        : null;
                      return (
                        <tr key={post.id} className="align-top">
                          <td className="py-2.5 pr-3 whitespace-nowrap font-mono text-[11px] text-ink">
                            <div>
                              {post.kind === "daily_first_blood" ? "daily_first_solve" : post.kind}
                            </div>
                            <div className="text-ink-faint">
                              {post.curveId ?? "global"} · {new Date(post.createdAtMs).toISOString().slice(0, 16).replace("T", " ")}Z
                            </div>
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap font-mono text-[11px]">
                            <span
                              className={cn(
                                post.status === "posted"
                                  ? "text-moss font-medium"
                                  : post.status === "failed"
                                    ? "text-crimson"
                                    : "text-ochre"
                              )}
                            >
                              {post.status}
                            </span>
                            {post.errorMessage && (
                              <div className="mt-0.5 max-w-[200px] whitespace-normal text-[10.5px] text-ink-faint">
                                {post.errorMessage}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-[11.5px] text-ink whitespace-pre-wrap max-w-[460px]">
                            {post.text}
                          </td>
                          <td className="py-2.5 pl-3 text-right whitespace-nowrap">
                            {tweetUrl ? (
                              <a
                                href={tweetUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-0.5 font-medium text-oxblood hover:underline"
                              >
                                <span>View</span>
                                <ArrowUpRight className="h-3.5 w-3.5" />
                              </a>
                            ) : (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={
                                  retryingXId === post.id ||
                                  !xData.config.enabled ||
                                  !xData.config.credentialsConfigured
                                }
                                onClick={() => void handleRetryX(post.id)}
                              >
                                {retryingXId === post.id ? "Posting…" : "Post now"}
                              </Button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>
      )}
    </main>
  );
}
