import { Fragment, useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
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
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  deleteAdminSubmission,
  fetchAdminSubmissions,
  type AdminSubmissionRecord,
  type AdminSubmissionsResponse,
} from "@/lib/api";
import { checkSignatureInBrowser } from "@/lib/crypto";
import { cn, formatDurationMs, middleTruncate } from "@/lib/format";
import { ALL_CURVES, type CurveId } from "@worker/curves";

const SESSION_KEY = "ecdlp_admin_token";

interface AdminPageProps {
  onNavigateArena: () => void;
}

export function AdminPage({ onNavigateArena }: AdminPageProps) {
  const [tokenInput, setTokenInput] = useState("");
  const [activeToken, setActiveToken] = useState<string>(
    () => sessionStorage.getItem(SESSION_KEY) ?? ""
  );
  const [authError, setAuthError] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(false);

  const [data, setData] = useState<AdminSubmissionsResponse | null>(null);
  const [curveFilter, setCurveFilter] = useState<CurveId | "all">("all");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [appliedQuery, setAppliedQuery] = useState<string>("");

  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [auditState, setAuditState] = useState<
    Record<number, "checking" | "valid" | "invalid">
  >({});

  const loadSubmissions = useCallback(
    async (tok: string, curve: CurveId | "all", q: string) => {
      if (!tok) return;
      setLoading(true);
      setAuthError(null);
      try {
        const res = await fetchAdminSubmissions(tok, { curve, q, limit: 200 });
        setData(res);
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
    setAuthError(null);
    setExpandedId(null);
    setConfirmDeleteId(null);
  }

  function copyText(key: string, val: string) {
    navigator.clipboard.writeText(val).catch(() => {});
    setCopiedKey(key);
    window.setTimeout(() => {
      setCopiedKey((cur) => (cur === key ? null : cur));
    }, 1300);
  }

  async function handleReverify(row: AdminSubmissionRecord) {
    if (!row.beaconRandomnessHex) return;
    setAuditState((prev) => ({ ...prev, [row.id]: "checking" }));
    try {
      const res = await checkSignatureInBrowser(
        row.curveId,
        row.round,
        row.beaconRandomnessHex,
        row.handle,
        row.signatureHex
      );
      setAuditState((prev) => ({ ...prev, [row.id]: res.valid ? "valid" : "invalid" }));
    } catch {
      setAuditState((prev) => ({ ...prev, [row.id]: "invalid" }));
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
        <div className="w-full max-w-md border-t border-b border-[#1B1414]/15 py-8 space-y-6">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h1 className="font-display text-2xl font-semibold uppercase tracking-[0.02em] text-[#1B1414]">
                Submissions Admin
              </h1>
              <p className="mt-1 text-xs text-[#5E504C]">
                Protected by Worker secret <code className="font-mono text-[#1B1414]">ADMIN_TOKEN</code>
              </p>
            </div>
            <button
              type="button"
              onClick={onNavigateArena}
              className="editorial-link text-xs text-[#5E504C] cursor-pointer"
            >
              Back
            </button>
          </div>

          <form onSubmit={handleUnlock} className="space-y-3.5">
            <div className="space-y-1">
              <label htmlFor="admin-token-input" className="text-xs text-[#5E504C]">
                Admin bearer token
              </label>
              <input
                id="admin-token-input"
                type="password"
                value={tokenInput}
                onChange={(e) => setTokenInput(e.target.value)}
                placeholder="Enter ADMIN_TOKEN…"
                autoComplete="current-password"
                className="w-full h-10 rounded-[3px] border border-[#1B1414]/20 bg-[#FAF7F1] px-3 font-mono text-sm text-[#1B1414] placeholder:text-[#84736D] focus:border-[#6D2222] outline-none"
              />
            </div>

            {authError && (
              <div className="text-xs text-[#A61C1C] flex items-start gap-2">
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

          <p className="text-[11px] leading-relaxed text-[#84736D]">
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
      <section className="flex flex-wrap items-end justify-between gap-4 border-b border-[#1B1414]/15 pb-5">
        <div className="space-y-1">
          <button
            type="button"
            onClick={onNavigateArena}
            className="inline-flex items-center gap-1.5 text-xs text-[#5E504C] hover:text-[#6D2222] cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back to leaderboard</span>
          </button>
          <h1 className="font-display text-3xl font-semibold uppercase tracking-[0.02em] text-[#1B1414]">
            Submissions Admin
          </h1>
          <p className="text-xs text-[#5E504C]">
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

      {/* Summary metrics */}
      <section className="space-y-4">
        <dl className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-6 border-b border-[#1B1414]/12 pb-6">
          {[
            { label: "Verified proofs", val: summary?.totalSubmissions ?? 0 },
            { label: "Unique handles", val: summary?.uniqueHandles ?? 0 },
            { label: "Unique IPs", val: summary?.uniqueIps ?? 0 },
            { label: "Countries", val: summary?.distinctCountries ?? 0 },
            { label: "Curves broken", val: `${summary?.curvesBroken ?? 0}/${ALL_CURVES.length}` },
            { label: "Failed attempts", val: summary?.totalFailedAttempts ?? 0 },
          ].map((tile) => (
            <div key={tile.label}>
              <dt className="text-[11px] uppercase tracking-[0.04em] text-[#84736D]">
                {tile.label}
              </dt>
              <dd className="mt-1 font-mono text-xl font-medium tabular text-[#1B1414]">
                {tile.val}
              </dd>
            </div>
          ))}
        </dl>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#5E504C]">
          <span>
            Failed attempts record <strong className="font-medium text-[#1B1414]">numerical counts only</strong> — zero failed IPs or rejected payloads are persisted.
          </span>
          <div className="flex flex-wrap items-center gap-3 font-mono text-[11px]">
            {summary && Object.keys(summary.failedByReason).length > 0 ? (
              Object.entries(summary.failedByReason).map(([reason, count]) => (
                <span key={reason} className="text-[#5E504C] tabular">
                  {reason}: <strong className="text-[#1B1414]">{count}</strong>
                </span>
              ))
            ) : (
              <span className="text-[#84736D]">0 rejected attempts</span>
            )}
          </div>
        </div>
      </section>

      {authError && (
        <p className="text-xs text-[#A61C1C]">{authError}</p>
      )}

      {/* Filter & Table */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1B1414]/15 pb-3">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-xs">
            <button
              type="button"
              onClick={() => setCurveFilter("all")}
              className={cn(
                "cursor-pointer",
                curveFilter === "all"
                  ? "text-[#6D2222] font-medium underline underline-offset-4"
                  : "text-[#84736D] hover:text-[#1B1414]"
              )}
            >
              all
            </button>
            {ALL_CURVES.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setCurveFilter(c.id)}
                className={cn(
                  "cursor-pointer whitespace-nowrap",
                  curveFilter === c.id
                    ? "text-[#6D2222] font-medium underline underline-offset-4"
                    : "text-[#84736D] hover:text-[#1B1414]"
                )}
              >
                {c.displayName.split(" ")[0]}
              </button>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              setAppliedQuery(searchQuery);
            }}
            className="flex items-center gap-2"
          >
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-[#84736D] absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search handle, IP, country, ASN…"
                className="h-8 w-56 rounded-[3px] border border-[#1B1414]/20 bg-[#FAF7F1] pl-8 pr-2.5 font-mono text-xs text-[#1B1414] placeholder:text-[#84736D] focus:border-[#6D2222] outline-none"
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
                className="editorial-link text-xs text-[#5E504C] cursor-pointer"
              >
                Clear
              </button>
            )}
          </form>
        </div>

        {loading && !data ? (
          <p className="py-8 text-xs text-[#84736D]">Loading submissions…</p>
        ) : rows.length === 0 ? (
          <p className="py-8 text-sm text-[#84736D]">No matching submissions recorded.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#1B1414]/15 text-[11px] text-[#84736D]">
                  <th className="py-2 pr-2 font-normal">ID</th>
                  <th className="py-2 px-3 font-normal">Handle / Curve</th>
                  <th className="py-2 px-3 font-normal">Submitted (UTC)</th>
                  <th className="py-2 px-3 font-normal">IP &amp; Geo</th>
                  <th className="py-2 px-3 font-normal">Network</th>
                  <th className="py-2 pl-3 text-right font-normal">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1B1414]/10">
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
                      <tr className={cn("hover:bg-[#EBE3D5]/40", isExpanded && "bg-[#EBE3D5]/50")}>
                        <td className="py-3 pr-2 font-mono text-[#84736D] tabular">#{row.id}</td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <div className="font-mono font-medium text-[#1B1414]">{row.handle}</div>
                          <div className="font-mono text-[11px] text-[#6D2222]">
                            {row.curveId} · #{row.round}
                          </div>
                        </td>
                        <td className="py-3 px-3 font-mono whitespace-nowrap tabular">
                          <div className="text-[#1B1414]">{submittedIso}</div>
                          <div className="text-[11px] text-[#27543E]">
                            +{formatDurationMs(row.solveMs)}
                          </div>
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <div className="font-mono text-[#1B1414]">
                            {row.submitter.ip ?? <span className="text-[#84736D]">pre-v1.2</span>}
                          </div>
                          <div className="text-[11px] text-[#5E504C]">{geo || "—"}</div>
                        </td>
                        <td className="py-3 px-3 max-w-[200px]">
                          <div className="font-mono text-[#1B1414] truncate">
                            {row.submitter.asn ? `AS${row.submitter.asn}` : "—"}
                            {row.submitter.asOrg ? ` · ${row.submitter.asOrg}` : ""}
                          </div>
                          <div className="font-mono text-[11px] text-[#84736D] truncate">
                            {row.submitter.colo ? `colo ${row.submitter.colo}` : "—"}
                          </div>
                        </td>
                        <td className="py-3 pl-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setExpandedId(isExpanded ? null : row.id)}
                              className="inline-flex items-center gap-1 editorial-link text-xs text-[#5E504C] cursor-pointer"
                            >
                              <span>Details</span>
                              {isExpanded ? (
                                <ChevronUp className="h-3 w-3" />
                              ) : (
                                <ChevronDown className="h-3 w-3" />
                              )}
                            </button>

                            {audit === "valid" ? (
                              <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[#27543E]">
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                OK
                              </span>
                            ) : (
                              <button
                                type="button"
                                disabled={audit === "checking" || !row.beaconRandomnessHex}
                                onClick={() => void handleReverify(row)}
                                title="Re-verify proof in browser"
                                className="text-[#84736D] hover:text-[#27543E] cursor-pointer"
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
                                  className="text-xs text-[#84736D] hover:text-[#1B1414] cursor-pointer"
                                >
                                  Cancel
                                </button>
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(row.id)}
                                title="Delete submission"
                                className="text-[#84736D] hover:text-[#A61C1C] cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>

                      {isExpanded && (
                        <tr className="bg-[#FAF7F1]">
                          <td colSpan={6} className="px-4 py-4 border-t border-[#1B1414]/10">
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-xs">
                              <dl className="grid grid-cols-[115px_minmax(0,1fr)] gap-y-1.5 gap-x-3 font-mono text-[11px]">
                                <dt className="text-[#84736D]">Client IP</dt>
                                <dd className="text-[#1B1414] flex items-center gap-2">
                                  <span>{row.submitter.ip ?? "—"}</span>
                                  {row.submitter.ip && (
                                    <button
                                      type="button"
                                      onClick={() => copyText(`ip-${row.id}`, row.submitter.ip!)}
                                      className="text-[#84736D] hover:text-[#6D2222] cursor-pointer"
                                    >
                                      {copiedKey === `ip-${row.id}` ? (
                                        <Check className="h-3 w-3 text-[#27543E]" />
                                      ) : (
                                        <Copy className="h-3 w-3" />
                                      )}
                                    </button>
                                  )}
                                </dd>
                                <dt className="text-[#84736D]">Location</dt>
                                <dd className="text-[#1B1414]">{geo || "—"}</dd>
                                <dt className="text-[#84736D]">ASN / Org</dt>
                                <dd className="text-[#1B1414]">
                                  {row.submitter.asn ? `AS${row.submitter.asn}` : "—"}
                                  {row.submitter.asOrg ? ` · ${row.submitter.asOrg}` : ""}
                                </dd>
                                <dt className="text-[#84736D]">Edge / TLS</dt>
                                <dd className="text-[#1B1414]">
                                  {row.submitter.colo ?? "—"} · {row.submitter.tls ?? "—"}
                                </dd>
                                <dt className="text-[#84736D]">CF-Ray</dt>
                                <dd className="text-[#1B1414] [overflow-wrap:anywhere]">
                                  {row.submitter.rayId ?? "—"}
                                </dd>
                                <dt className="text-[#84736D]">User-Agent</dt>
                                <dd className="text-[#5E504C] [overflow-wrap:anywhere]">
                                  {row.submitter.userAgent ?? "—"}
                                </dd>
                              </dl>

                              <dl className="grid grid-cols-[115px_minmax(0,1fr)] gap-y-1.5 gap-x-3 font-mono text-[11px]">
                                <dt className="text-[#84736D]">Verified By</dt>
                                <dd className="text-[#1B1414]">{row.verifiedBy ?? "server"}</dd>
                                <dt className="text-[#84736D]">Elapsed (UTC)</dt>
                                <dd className="text-[#27543E] tabular">
                                  {formatDurationMs(row.solveMs)} ({row.solveMs} ms)
                                </dd>
                                <dt className="text-[#84736D]">Compute (Self)</dt>
                                <dd className="text-[#1B1414] tabular">
                                  {row.computeMs !== null
                                    ? `${formatDurationMs(row.computeMs)} (${row.computeMs} ms)`
                                    : "—"}
                                </dd>
                                <dt className="text-[#84736D]">Client Meta</dt>
                                <dd className="text-[#5E504C] [overflow-wrap:anywhere]">
                                  {row.clientMeta ?? "—"}
                                </dd>
                                <dt className="text-[#84736D]">Public Key Q</dt>
                                <dd className="text-[#5E504C] [overflow-wrap:anywhere]">
                                  {row.publicKeyHex}
                                </dd>
                                <dt className="text-[#84736D]">Signature Hex</dt>
                                <dd className="text-[#1B1414] [overflow-wrap:anywhere]">
                                  <span>{middleTruncate(row.signatureHex, 20, 14)}</span>
                                  <button
                                    type="button"
                                    onClick={() => copyText(`sig-${row.id}`, row.signatureHex)}
                                    className="ml-2 editorial-link text-[#6D2222] cursor-pointer"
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
    </main>
  );
}
