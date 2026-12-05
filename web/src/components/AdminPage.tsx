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
  Globe,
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

  // Unauthenticated lock gate
  if (!activeToken || (!data && !loading)) {
    return (
      <main className="mx-auto flex w-full max-w-[1360px] flex-1 flex-col items-center justify-center px-4 py-12 sm:px-6 lg:px-8">
        <div className="w-full max-w-md rounded-[4px] border border-[#232B27] bg-[#0D100F] p-6 space-y-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-[4px] border border-[#232B27] bg-[#070809] text-[#B8FF00]">
                <Lock className="h-4 w-4" />
              </span>
              <div>
                <h1 className="text-base font-semibold text-[#EEF2ED]">
                  Submissions Admin Console
                </h1>
                <p className="text-xs text-[#69776E]">
                  Protected by Worker secret <code className="font-mono">ADMIN_TOKEN</code>
                </p>
              </div>
            </div>
            <Button variant="outline" size="sm" onClick={onNavigateArena}>
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Arena</span>
            </Button>
          </div>

          <form onSubmit={handleUnlock} className="space-y-3">
            <div className="space-y-1.5">
              <label htmlFor="admin-token-input" className="text-xs font-medium text-[#9CA9A0]">
                Admin bearer token
              </label>
              <input
                id="admin-token-input"
                type="password"
                value={tokenInput}
                onChange={(e) => setTokenInput(e.target.value)}
                placeholder="Enter ADMIN_TOKEN…"
                autoComplete="current-password"
                className="w-full h-10 rounded-[4px] border border-[#232B27] bg-[#070809] px-3 font-mono text-sm text-[#EEF2ED] placeholder:text-[#4F5B53] focus:border-[#B8FF00] outline-none"
              />
            </div>

            {authError && (
              <div className="rounded-[4px] border border-[#FF3B3B]/45 bg-[#FF3B3B]/10 px-3 py-2 text-xs text-[#FF8A8A] flex items-start gap-2">
                <AlertCircle className="h-4 w-4 text-[#FF3B3B] shrink-0 mt-0.5" />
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

          <p className="text-[11px] leading-relaxed text-[#69776E]">
            Token is kept only in browser <code className="font-mono">sessionStorage</code> for this tab and verified server-side with constant-time SHA-256 comparison. Rotate anytime via{" "}
            <code className="font-mono text-[#9CA9A0]">wrangler secret put ADMIN_TOKEN</code>.
          </p>
        </div>
      </main>
    );
  }

  const summary = data?.summary;
  const rows = data?.submissions ?? [];

  return (
    <main className="mx-auto w-full max-w-[1360px] flex-1 px-4 pt-6 sm:px-6 lg:px-8 space-y-6">
      {/* Admin Header */}
      <section className="flex flex-wrap items-center justify-between gap-3 border-b border-[#232B27] pb-4">
        <div className="flex items-center gap-3">
          <Button variant="outline" size="sm" onClick={onNavigateArena}>
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Arena</span>
          </Button>
          <div>
            <h1 className="text-xl font-bold tracking-[-0.02em] text-[#EEF2ED]">
              Submissions Admin Console
            </h1>
            <p className="text-xs text-[#9CA9A0]">
              Full submitter telemetry: IP, geo, ASN, Cloudflare Ray ID, User-Agent, and raw proofs.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            disabled={loading}
            onClick={() => void loadSubmissions(activeToken, curveFilter, appliedQuery)}
          >
            <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} />
            <span>Refresh</span>
          </Button>
          <Button variant="secondary" size="sm" disabled={!data} onClick={exportJson}>
            <Download className="h-3.5 w-3.5" />
            <span>Export JSON</span>
          </Button>
          <Button variant="danger" size="sm" onClick={handleLock}>
            <LogOut className="h-3.5 w-3.5" />
            <span>Lock</span>
          </Button>
        </div>
      </section>

      {/* Summary Telemetry Strip */}
      <section className="space-y-3">
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {[
            { label: "VERIFIED PROOFS", val: summary?.totalSubmissions ?? 0 },
            { label: "UNIQUE HANDLES", val: summary?.uniqueHandles ?? 0 },
            { label: "UNIQUE IPS", val: summary?.uniqueIps ?? 0 },
            { label: "COUNTRIES", val: summary?.distinctCountries ?? 0 },
            {
              label: "CURVES BROKEN",
              val: `${summary?.curvesBroken ?? 0}/${ALL_CURVES.length}`,
            },
            {
              label: "FAILED ATTEMPTS",
              val: summary?.totalFailedAttempts ?? 0,
            },
          ].map((tile) => (
            <div
              key={tile.label}
              className="rounded-[4px] border border-[#232B27] bg-[#0D100F] px-3.5 py-2.5"
            >
              <div className="font-mono text-[10px] text-[#69776E]">{tile.label}</div>
              <div className="mt-1 font-mono text-lg font-semibold tabular text-[#EEF2ED]">
                {tile.val}
              </div>
            </div>
          ))}
        </div>

        <div className="rounded-[4px] border border-[#232B27] bg-[#0D100F] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="text-[#9CA9A0]">
            Failed attempts store{" "}
            <strong className="text-[#EEF2ED]">numerical counts only</strong> — zero failed IPs, headers, or rejected payloads are persisted.
          </span>
          <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
            {summary && Object.keys(summary.failedByReason).length > 0 ? (
              Object.entries(summary.failedByReason).map(([reason, count]) => (
                <span
                  key={reason}
                  className="rounded-[2px] border border-[#232B27] bg-[#070809] px-2 py-0.5 text-[#9CA9A0] tabular"
                >
                  {reason}: <span className="text-[#EEF2ED]">{count}</span>
                </span>
              ))
            ) : (
              <span className="text-[#69776E]">0 rejected attempts recorded</span>
            )}
          </div>
        </div>
      </section>

      {authError && (
        <div className="rounded-[4px] border border-[#FF3B3B]/45 bg-[#FF3B3B]/10 px-3.5 py-2.5 text-xs text-[#FF8A8A] flex items-center gap-2">
          <AlertCircle className="h-4 w-4 text-[#FF3B3B] shrink-0" />
          <span>{authError}</span>
        </div>
      )}

      {/* Filter + Search Bar */}
      <section className="rounded-[4px] border border-[#232B27] bg-[#0D100F] overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#232B27] px-4 py-3">
          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              onClick={() => setCurveFilter("all")}
              className={cn(
                "px-2 py-1 rounded-[2px] font-mono text-[11px] border cursor-pointer whitespace-nowrap",
                curveFilter === "all"
                  ? "border-[#B8FF00]/50 bg-[#B8FF00]/10 text-[#B8FF00]"
                  : "border-[#232B27] bg-[#070809] text-[#9CA9A0] hover:text-[#EEF2ED]"
              )}
            >
              All
            </button>
            {ALL_CURVES.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setCurveFilter(c.id)}
                className={cn(
                  "px-2 py-1 rounded-[2px] font-mono text-[11px] border cursor-pointer whitespace-nowrap",
                  curveFilter === c.id
                    ? "border-[#B8FF00]/50 bg-[#B8FF00]/10 text-[#B8FF00]"
                    : "border-[#232B27] bg-[#070809] text-[#9CA9A0] hover:text-[#EEF2ED]"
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
            className="flex items-center gap-1.5"
          >
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-[#69776E] absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search handle, IP, country, ASN, Ray…"
                className="h-8 w-64 rounded-[4px] border border-[#232B27] bg-[#070809] pl-8 pr-2.5 font-mono text-xs text-[#EEF2ED] placeholder:text-[#4F5B53] focus:border-[#B8FF00] outline-none"
              />
            </div>
            <Button type="submit" variant="secondary" size="sm">
              Filter
            </Button>
            {appliedQuery && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setSearchQuery("");
                  setAppliedQuery("");
                }}
              >
                Clear
              </Button>
            )}
          </form>
        </div>

        {/* Submissions Table */}
        {loading && !data ? (
          <div className="px-4 py-12 text-center font-mono text-xs text-[#9CA9A0]">
            Loading submissions telemetry…
          </div>
        ) : rows.length === 0 ? (
          <div className="px-4 py-12 text-center font-mono text-xs text-[#9CA9A0]">
            No matching submissions recorded.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#232B27] bg-[#0A0C0B] font-mono text-[11px] text-[#69776E]">
                  <th className="py-2.5 pl-4 pr-2 font-medium">ID</th>
                  <th className="py-2.5 px-3 font-medium">HANDLE / CURVE</th>
                  <th className="py-2.5 px-3 font-medium">SUBMITTED (UTC)</th>
                  <th className="py-2.5 px-3 font-medium">IP &amp; LOCATION</th>
                  <th className="py-2.5 px-3 font-medium">NETWORK / EDGE</th>
                  <th className="py-2.5 px-3 font-medium">CLIENT / UA</th>
                  <th className="py-2.5 pl-3 pr-4 text-right font-medium">ACTIONS</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1D2420]">
                {rows.map((row) => {
                  const isExpanded = expandedId === row.id;
                  const audit = auditState[row.id];
                  const geo = [row.submitter.city, row.submitter.region, row.submitter.country]
                    .filter(Boolean)
                    .join(", ");
                  const submittedIso = new Date(row.verifiedAtMs)
                    .toISOString()
                    .replace("T", " ")
                    .slice(0, 23);

                  return (
                    <Fragment key={row.id}>
                      <tr className={cn("hover:bg-[#131815]", isExpanded && "bg-[#151C18]")}>
                        <td className="py-3 pl-4 pr-2 font-mono text-[#69776E] tabular whitespace-nowrap">
                          #{row.id}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <div className="font-mono font-semibold text-[#EEF2ED]">{row.handle}</div>
                          <div className="mt-0.5 flex items-center gap-1.5 font-mono text-[11px] text-[#9CA9A0]">
                            <span className="rounded-[2px] border border-[#232B27] bg-[#070809] px-1 py-0.5 text-[#B8FF00]">
                              {row.curveId}
                            </span>
                            <span className="tabular">#{row.round}</span>
                          </div>
                        </td>
                        <td className="py-3 px-3 font-mono whitespace-nowrap tabular">
                          <div className="text-[#EEF2ED]">{submittedIso}</div>
                          <div className="text-[11px] text-[#B8FF00] mt-0.5">
                            +{formatDurationMs(row.solveMs)} from drop
                          </div>
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <div className="font-mono text-[#EEF2ED]">
                            {row.submitter.ip ?? (
                              <span className="text-[#69776E]">pre-v1.2 (not captured)</span>
                            )}
                          </div>
                          <div className="mt-0.5 flex items-center gap-1 text-[11px] text-[#9CA9A0]">
                            <Globe className="h-3 w-3 shrink-0 text-[#69776E]" />
                            <span>{geo || "—"}</span>
                          </div>
                        </td>
                        <td className="py-3 px-3 max-w-[210px]">
                          <div
                            className="font-mono text-[#EEF2ED] truncate"
                            title={row.submitter.asOrg ?? undefined}
                          >
                            {row.submitter.asn ? `AS${row.submitter.asn}` : "—"}
                            {row.submitter.asOrg ? ` · ${row.submitter.asOrg}` : ""}
                          </div>
                          <div className="mt-0.5 font-mono text-[11px] text-[#69776E] truncate">
                            {row.submitter.colo ? `colo ${row.submitter.colo}` : "—"}
                            {row.submitter.tls ? ` · ${row.submitter.tls}` : ""}
                          </div>
                        </td>
                        <td className="py-3 px-3 max-w-[230px]">
                          <div
                            className="font-mono text-[11px] text-[#EEF2ED] truncate"
                            title={row.clientMeta ?? undefined}
                          >
                            {row.clientMeta ?? "—"}
                          </div>
                          <div
                            className="mt-0.5 font-mono text-[11px] text-[#69776E] truncate"
                            title={row.submitter.userAgent ?? undefined}
                          >
                            {row.submitter.userAgent ?? "—"}
                          </div>
                        </td>
                        <td className="py-3 pl-3 pr-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => setExpandedId(isExpanded ? null : row.id)}
                            >
                              {isExpanded ? (
                                <ChevronUp className="h-3.5 w-3.5" />
                              ) : (
                                <ChevronDown className="h-3.5 w-3.5" />
                              )}
                              <span>Details</span>
                            </Button>

                            {audit === "valid" ? (
                              <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[#B8FF00] px-1.5">
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                OK
                              </span>
                            ) : (
                              <Button
                                variant="ghost"
                                size="sm"
                                disabled={audit === "checking" || !row.beaconRandomnessHex}
                                onClick={() => void handleReverify(row)}
                                title="Re-verify cryptographic proof in browser"
                              >
                                <ShieldCheck className="h-3.5 w-3.5" />
                              </Button>
                            )}

                            {confirmDeleteId === row.id ? (
                              <div className="inline-flex items-center gap-1">
                                <Button
                                  variant="danger"
                                  size="sm"
                                  disabled={deletingId === row.id}
                                  onClick={() => void handleDelete(row.id)}
                                >
                                  {deletingId === row.id ? "…" : "Confirm"}
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => setConfirmDeleteId(null)}
                                >
                                  Cancel
                                </Button>
                              </div>
                            ) : (
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => setConfirmDeleteId(row.id)}
                                title="Delete submission"
                              >
                                <Trash2 className="h-3.5 w-3.5 text-[#FF6B6B]" />
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>

                      {isExpanded && (
                        <tr className="bg-[#070809]">
                          <td colSpan={7} className="px-4 py-4 border-t border-[#1D2420]">
                            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
                              <div className="rounded-[4px] border border-[#232B27] bg-[#0D100F] p-3.5 space-y-2">
                                <div className="font-mono text-[10px] font-semibold text-[#B8FF00]">
                                  SUBMITTER REQUEST TELEMETRY
                                </div>
                                <dl className="grid grid-cols-[120px_minmax(0,1fr)] gap-y-1.5 gap-x-3 font-mono text-[11px]">
                                  <dt className="text-[#69776E]">Client IP</dt>
                                  <dd className="text-[#EEF2ED] flex items-center gap-2">
                                    <span>{row.submitter.ip ?? "—"}</span>
                                    {row.submitter.ip && (
                                      <button
                                        type="button"
                                        onClick={() => copyText(`ip-${row.id}`, row.submitter.ip!)}
                                        className="text-[#9CA9A0] hover:text-[#B8FF00] cursor-pointer"
                                      >
                                        {copiedKey === `ip-${row.id}` ? (
                                          <Check className="h-3 w-3 text-[#B8FF00]" />
                                        ) : (
                                          <Copy className="h-3 w-3" />
                                        )}
                                      </button>
                                    )}
                                  </dd>
                                  <dt className="text-[#69776E]">Location</dt>
                                  <dd className="text-[#EEF2ED]">{geo || "—"}</dd>
                                  <dt className="text-[#69776E]">ASN / Org</dt>
                                  <dd className="text-[#EEF2ED]">
                                    {row.submitter.asn ? `AS${row.submitter.asn}` : "—"}
                                    {row.submitter.asOrg ? ` · ${row.submitter.asOrg}` : ""}
                                  </dd>
                                  <dt className="text-[#69776E]">Edge / TLS</dt>
                                  <dd className="text-[#EEF2ED]">
                                    {row.submitter.colo ?? "—"} · {row.submitter.tls ?? "—"}
                                  </dd>
                                  <dt className="text-[#69776E]">CF-Ray</dt>
                                  <dd className="text-[#EEF2ED] [overflow-wrap:anywhere]">
                                    {row.submitter.rayId ?? "—"}
                                  </dd>
                                  <dt className="text-[#69776E]">Origin / Referer</dt>
                                  <dd className="text-[#EEF2ED] [overflow-wrap:anywhere]">
                                    {row.submitter.origin ?? "—"}
                                  </dd>
                                  <dt className="text-[#69776E]">User-Agent</dt>
                                  <dd className="text-[#9CA9A0] [overflow-wrap:anywhere]">
                                    {row.submitter.userAgent ?? "—"}
                                  </dd>
                                  <dt className="text-[#69776E]">Client Meta</dt>
                                  <dd className="text-[#9CA9A0] [overflow-wrap:anywhere]">
                                    {row.clientMeta ?? "—"}
                                  </dd>
                                </dl>
                              </div>

                              <div className="rounded-[4px] border border-[#232B27] bg-[#0D100F] p-3.5 space-y-2">
                                <div className="font-mono text-[10px] font-semibold text-[#38BDF8]">
                                  CRYPTOGRAPHIC PROOF RECORD
                                </div>
                                <dl className="grid grid-cols-[120px_minmax(0,1fr)] gap-y-1.5 gap-x-3 font-mono text-[11px]">
                                  <dt className="text-[#69776E]">Handle / Curve</dt>
                                  <dd className="text-[#EEF2ED]">
                                    {row.handle} · {row.curveId} (round #{row.round})
                                  </dd>
                                  <dt className="text-[#69776E]">Verified By</dt>
                                  <dd className="text-[#EEF2ED]">{row.verifiedBy ?? "server"}</dd>
                                  <dt className="text-[#69776E]">Verified At</dt>
                                  <dd className="text-[#EEF2ED] tabular">
                                    {new Date(row.verifiedAtMs).toISOString()} ({row.verifiedAtMs})
                                  </dd>
                                  <dt className="text-[#69776E]">Solve Elapsed</dt>
                                  <dd className="text-[#B8FF00] tabular">
                                    {formatDurationMs(row.solveMs)} ({row.solveMs} ms)
                                  </dd>
                                  <dt className="text-[#69776E]">Compute (Self)</dt>
                                  <dd className="text-[#EEF2ED] tabular">
                                    {row.computeMs !== null
                                      ? `${formatDurationMs(row.computeMs)} (${row.computeMs} ms)`
                                      : "—"}
                                  </dd>
                                  <dt className="text-[#69776E]">Public Key Q</dt>
                                  <dd className="text-[#9CA9A0] [overflow-wrap:anywhere]">
                                    {row.publicKeyHex}
                                  </dd>
                                  <dt className="text-[#69776E]">Signature Hex</dt>
                                  <dd className="text-[#EEF2ED] [overflow-wrap:anywhere]">
                                    <span>{middleTruncate(row.signatureHex, 24, 16)}</span>
                                    <button
                                      type="button"
                                      onClick={() => copyText(`sig-${row.id}`, row.signatureHex)}
                                      className="ml-2 text-[#B8FF00] hover:underline cursor-pointer"
                                    >
                                      {copiedKey === `sig-${row.id}` ? "Copied" : "Copy full"}
                                    </button>
                                  </dd>
                                </dl>
                              </div>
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
