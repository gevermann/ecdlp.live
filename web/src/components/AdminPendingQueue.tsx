import { useState } from "react";
import { Link } from "react-router";
import {
  AlertCircle,
  ArrowUpRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Download,
  ShieldAlert,
  ShieldCheck,
  X,
} from "lucide-react";
import { CurveGlyph } from "@/components/CurveGlyph";
import { Button } from "@/components/ui/button";
import {
  approveAdminPending,
  downloadAdminPendingBundle,
  rejectAdminPending,
  type AdminPendingItem,
  type AdminPendingListResponse,
} from "@/lib/api";
import { cn, formatDurationMs, middleTruncate } from "@/lib/format";
import { CURVE_PRESENTATION } from "@/lib/humanCopy";
import { useCopyFeedback } from "@/lib/useCopyFeedback";

function formatRelativeAge(ms: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  const min = Math.floor(diffSec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ${min % 60}m ago`;
  const days = Math.floor(hr / 24);
  return `${days}d ${hr % 24}h ago`;
}

function pendingKey(item: Pick<AdminPendingItem, "kind" | "id">): string {
  return `${item.kind}:${item.id}`;
}

function bundleFilenameFor(item: AdminPendingItem): string {
  const target = item.kind === "special" ? (item.specialSlug ?? item.curveId) : item.curveId;
  return `ecdlp-pending-${item.kind}-${item.id}-${target}-${item.handle}.json`;
}

interface AdminPendingQueueProps {
  token: string;
  pendingData: AdminPendingListResponse | null;
  rejectedItems: AdminPendingItem[];
  onActionComplete: () => Promise<void>;
}

export function AdminPendingQueue({
  token,
  pendingData,
  rejectedItems,
  onActionComplete,
}: AdminPendingQueueProps) {
  const { copiedKey, copy } = useCopyFeedback(1400);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<{
    kind: "ok" | "err";
    text: string;
    canonicalPath?: string;
  } | null>(null);

  // Non-canary inline approve confirmation state
  const [inlineApproveKey, setInlineApproveKey] = useState<string | null>(null);
  const [inlineAuditChecked, setInlineAuditChecked] = useState<boolean>(false);

  // Inline 2-step reject confirmation state
  const [confirmRejectKey, setConfirmRejectKey] = useState<string | null>(null);

  // 2-factor modal state for Production Canary & Vault approvals
  const [modalItem, setModalItem] = useState<AdminPendingItem | null>(null);
  const [modalAuditChecked, setModalAuditChecked] = useState<boolean>(false);
  const [modalTypedTarget, setModalTypedTarget] = useState<string>("");

  // Rejected archive disclosure
  const [rejectedOpen, setRejectedOpen] = useState<boolean>(false);

  const pendingItems = pendingData?.items ?? [];
  const rejectedCount = pendingData?.counts.rejected ?? rejectedItems.length;

  if (pendingItems.length === 0 && rejectedCount === 0 && !notice) {
    return null;
  }

  const origin =
    typeof window !== "undefined" ? window.location.origin : "https://ecdlp.live";

  async function handleDownload(item: AdminPendingItem) {
    const key = pendingKey(item);
    setDownloadingKey(key);
    setNotice(null);
    try {
      await downloadAdminPendingBundle(token, item.kind, item.id, bundleFilenameFor(item));
    } catch (err) {
      setNotice({
        kind: "err",
        text: err instanceof Error ? err.message : "Bundle download failed",
      });
    } finally {
      setDownloadingKey(null);
    }
  }

  async function executeApprove(item: AdminPendingItem) {
    const key = pendingKey(item);
    setBusyKey(key);
    setNotice(null);
    try {
      const res = await approveAdminPending(token, item.kind, item.id, {
        reviewerNote: notes[key]?.trim() || undefined,
        expectedFingerprint: item.signatureFingerprintSha256,
      });
      setInlineApproveKey(null);
      setInlineAuditChecked(false);
      setModalItem(null);
      setModalAuditChecked(false);
      setModalTypedTarget("");
      const canonicalPath =
        item.kind === "special" && item.specialSlug
          ? `/vault/${item.specialSlug}`
          : `/proof/${res.acceptedSubmissionId}`;
      setNotice({
        kind: "ok",
        text: `Approved receipt #${item.id} (${item.handle}) and published proof #${res.acceptedSubmissionId}. X draft queued below for manual review.`,
        canonicalPath,
      });
      await onActionComplete();
    } catch (err) {
      setNotice({
        kind: "err",
        text: err instanceof Error ? err.message : "Approval failed",
      });
    } finally {
      setBusyKey(null);
    }
  }

  async function executeReject(item: AdminPendingItem) {
    const key = pendingKey(item);
    setBusyKey(key);
    setNotice(null);
    try {
      await rejectAdminPending(token, item.kind, item.id, {
        reviewerNote: notes[key]?.trim() || undefined,
      });
      setConfirmRejectKey(null);
      setNotice({
        kind: "ok",
        text: `Rejected receipt #${item.id} (${item.handle}). Forensics preserved and slot freed for resubmission.`,
      });
      await onActionComplete();
    } catch (err) {
      setNotice({
        kind: "err",
        text: err instanceof Error ? err.message : "Reject failed",
      });
    } finally {
      setBusyKey(null);
    }
  }

  const expectedModalPhrase = modalItem
    ? modalItem.kind === "special"
      ? (modalItem.specialSlug ?? modalItem.curveId)
      : modalItem.curveId
    : "";
  const canConfirmModal =
    modalItem !== null &&
    modalAuditChecked &&
    modalTypedTarget.trim().toLowerCase() === expectedModalPhrase.toLowerCase();

  return (
    <section aria-label="Pending offline validation" className="space-y-4">
      {notice && (
        <div
          className={cn(
            "border-l-2 pl-3.5 pr-3 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2",
            notice.kind === "ok"
              ? "border-moss/75 bg-moss/[0.06] text-moss"
              : "border-crimson/75 bg-crimson/[0.06] text-crimson"
          )}
        >
          <span className="inline-flex items-center gap-1.5 font-medium">
            {notice.kind === "ok" ? (
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            )}
            <span>{notice.text}</span>
          </span>
          {notice.canonicalPath && (
            <Link
              to={notice.canonicalPath}
              className="inline-flex items-center gap-1 font-medium text-oxblood hover:underline"
            >
              <span>Inspect published page</span>
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          )}
        </div>
      )}

      {pendingItems.length > 0 && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-editorial text-[22px] font-medium tracking-[-0.015em] text-ochre inline-flex items-center gap-2">
              <Clock className="h-4 w-4 shrink-0" />
              <span>Pending offline validation ({pendingItems.length})</span>
            </h2>
            <span className="text-xs text-ink-muted">
              Held privately until verified offline via{" "}
              <code className="font-mono text-ink">independent-verify-bundle.py</code>
            </span>
          </div>

          <div className="space-y-4">
            {pendingItems.map((item) => {
              const key = pendingKey(item);
              const pres = CURVE_PRESENTATION[item.curveId];
              const filename = bundleFilenameFor(item);
              const pyCmd = `python3 scripts/independent-verify-bundle.py ~/Downloads/${filename}`;
              const curlCmd = `curl -fsS -H "Authorization: Bearer $ECDLP_ADMIN_TOKEN" ${origin}/api/admin/pending/${item.kind}/${item.id}/bundle | python3 scripts/independent-verify-bundle.py -`;
              const isBusy = busyKey === key;
              const fpPrefix = item.signatureFingerprintSha256.slice(0, 16);
              const location = [
                item.submitter.city,
                item.submitter.region,
                item.submitter.country,
              ]
                .filter(Boolean)
                .join(", ");

              return (
                <article
                  key={key}
                  id={`pending-${item.id}`}
                  data-pending-card={key}
                  className={cn(
                    "border border-ink/14 border-l-[3px] bg-paper-lift p-4 sm:p-5 space-y-4",
                    item.isCanaryImpact ? "border-l-crimson" : "border-l-ochre"
                  )}
                >
                  {/* Card header */}
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-ink/10 pb-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <CurveGlyph curveId={item.curveId} color={pres.accent} size={15} />
                        <span className="text-[15px] font-semibold text-ink">
                          {item.kind === "special"
                            ? `The Vault: ${item.specialName ?? item.specialSlug}`
                            : item.curveDisplayName}
                        </span>
                        <span className="text-xs text-ink-muted font-mono">
                          {item.kind === "special"
                            ? `${item.curveDisplayName} · ${item.specialSlug}`
                            : `${item.utcDate} UTC · round #${item.round}`}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={cn(
                            "inline-flex items-center gap-1 rounded-[2px] border px-1.5 py-0.5 font-mono text-[10.5px] font-medium",
                            item.isCanaryImpact
                              ? "border-crimson/40 bg-crimson/10 text-crimson"
                              : "border-ochre/40 bg-ochre/10 text-ochre"
                          )}
                        >
                          {item.isCanaryImpact
                            ? "CANARY IMPACT · FLIPS SITE-WIDE ALERT ON ACCEPT"
                            : `FRONTIER MILESTONE · >=2^60 (${item.effectiveSecurityBits}b)`}
                        </span>
                        <span className="font-mono text-[11px] text-ink-muted">
                          fp: {fpPrefix}
                        </span>
                      </div>
                    </div>

                    <div className="text-right font-mono text-xs tabular shrink-0">
                      <div className="font-semibold text-ink">Receipt #{item.id}</div>
                      <div className="text-ink-muted">{formatRelativeAge(item.submittedAtMs)}</div>
                    </div>
                  </div>

                  {/* Locked metadata + forensics */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                    <dl className="space-y-1.5">
                      <div className="flex items-baseline justify-between gap-2">
                        <dt className="text-ink-muted">Handle</dt>
                        <dd className="font-mono font-medium text-ink">{item.handle}</dd>
                      </div>
                      <div className="flex items-baseline justify-between gap-2">
                        <dt className="text-ink-muted">Locked UTC</dt>
                        <dd className="font-mono text-ink tabular">
                          {new Date(item.submittedAtMs).toISOString()}
                        </dd>
                      </div>
                      {item.solveMs !== null ? (
                        <div className="flex items-baseline justify-between gap-2">
                          <dt className="text-ink-muted">Locked elapsed</dt>
                          <dd className="font-mono font-semibold text-ink tabular">
                            {formatDurationMs(item.solveMs)} ({item.solveMs}ms)
                          </dd>
                        </div>
                      ) : (
                        <div className="flex items-baseline justify-between gap-2">
                          <dt className="text-ink-muted">Key nature</dt>
                          <dd className="font-mono text-ink">{item.keyNature}</dd>
                        </div>
                      )}
                      {item.computeMs !== null && (
                        <div className="flex items-baseline justify-between gap-2">
                          <dt className="text-ink-muted">Compute (self)</dt>
                          <dd className="font-mono text-ink-body tabular">
                            {formatDurationMs(item.computeMs)}
                          </dd>
                        </div>
                      )}
                      <div className="flex items-baseline justify-between gap-2">
                        <dt className="text-ink-muted">Worker verifier</dt>
                        <dd className="font-mono text-ink-body">{item.verifiedBy ?? "worker"}</dd>
                      </div>
                      <div className="flex items-baseline justify-between gap-2">
                        <dt className="text-ink-muted">Signature</dt>
                        <dd className="inline-flex items-center gap-1.5 font-mono text-[11px] text-ink">
                          <span>{middleTruncate(item.signatureHex, 12, 10)}</span>
                          <button
                            type="button"
                            onClick={() => copy(`sig:${key}`, item.signatureHex)}
                            className="editorial-link text-ink-secondary cursor-pointer"
                          >
                            {copiedKey === `sig:${key}` ? "Copied" : "Copy sig"}
                          </button>
                        </dd>
                      </div>
                    </dl>

                    <dl className="space-y-1.5 md:border-l md:border-ink/10 md:pl-4">
                      <div className="flex items-baseline justify-between gap-2">
                        <dt className="text-ink-muted">Client IP</dt>
                        <dd className="inline-flex items-center gap-1.5 font-mono text-ink">
                          <span>{item.submitter.ip ?? "n/a"}</span>
                          {item.submitter.ip && (
                            <button
                              type="button"
                              onClick={() => copy(`ip:${key}`, item.submitter.ip!)}
                              className="editorial-link text-ink-secondary cursor-pointer"
                            >
                              {copiedKey === `ip:${key}` ? "Copied" : "Copy"}
                            </button>
                          )}
                        </dd>
                      </div>
                      <div className="flex items-baseline justify-between gap-2">
                        <dt className="text-ink-muted">Geo</dt>
                        <dd className="font-mono text-ink-body">{location || "n/a"}</dd>
                      </div>
                      <div className="flex items-baseline justify-between gap-2">
                        <dt className="text-ink-muted">ASN / Org</dt>
                        <dd className="font-mono text-ink-body truncate max-w-[260px]">
                          {item.submitter.asn ? `AS${item.submitter.asn}` : "n/a"}
                          {item.submitter.asOrg ? ` · ${item.submitter.asOrg}` : ""}
                        </dd>
                      </div>
                      <div className="flex items-baseline justify-between gap-2">
                        <dt className="text-ink-muted">Edge / TLS</dt>
                        <dd className="font-mono text-ink-body">
                          {[item.submitter.colo, item.submitter.tls].filter(Boolean).join(" · ") ||
                            "n/a"}
                        </dd>
                      </div>
                      <div className="flex items-baseline justify-between gap-2">
                        <dt className="text-ink-muted">CF-Ray</dt>
                        <dd className="font-mono text-[11px] text-ink-body">
                          {item.submitter.rayId ?? "n/a"}
                        </dd>
                      </div>
                      <div className="flex items-baseline justify-between gap-2">
                        <dt className="text-ink-muted">Client meta</dt>
                        <dd className="font-mono text-[11px] text-ink-body truncate max-w-[260px]">
                          {item.clientMeta ?? "not reported"}
                        </dd>
                      </div>
                    </dl>
                  </div>

                  {/* Step 1: Offline verification bar */}
                  <div className="border-t border-ink/10 pt-3 space-y-2">
                    <div className="text-[11px] font-medium text-ink-muted">
                      Step 1: Verify offline (independent Python verifier, zero token in shell history)
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={downloadingKey === key}
                        onClick={() => void handleDownload(item)}
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span>
                          {downloadingKey === key ? "Downloading…" : "Download pending bundle JSON"}
                        </span>
                      </Button>

                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => copy(`py:${key}`, pyCmd)}
                      >
                        {copiedKey === `py:${key}` ? (
                          <Check className="h-3.5 w-3.5 text-moss" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                        <span>
                          {copiedKey === `py:${key}`
                            ? "Copied verify command"
                            : "Copy Python verify command"}
                        </span>
                      </Button>

                      <button
                        type="button"
                        onClick={() => copy(`curl:${key}`, curlCmd)}
                        className="editorial-link text-xs text-ink-secondary hover:text-oxblood cursor-pointer px-1"
                      >
                        {copiedKey === `curl:${key}`
                          ? "Copied curl pipe command"
                          : "Copy curl pipe command"}
                      </button>
                    </div>
                  </div>

                  {/* Step 2: Decision bar */}
                  <div className="border-t border-ink/10 pt-3 space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
                      <input
                        type="text"
                        maxLength={500}
                        value={notes[key] ?? ""}
                        onChange={(e) =>
                          setNotes((prev) => ({ ...prev, [key]: e.target.value }))
                        }
                        placeholder="Offline audit note or rejection reason (optional)…"
                        className="flex-1 h-8 rounded-[3px] border border-ink/18 bg-paper px-2.5 text-xs text-ink placeholder:text-ink-faint focus:border-oxblood outline-none"
                      />

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {confirmRejectKey === key ? (
                          <>
                            <Button
                              type="button"
                              variant="danger"
                              size="sm"
                              disabled={isBusy}
                              onClick={() => void executeReject(item)}
                            >
                              <span>{isBusy ? "Rejecting…" : "Confirm reject"}</span>
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={isBusy}
                              onClick={() => setConfirmRejectKey(null)}
                            >
                              <span>Cancel</span>
                            </Button>
                          </>
                        ) : (
                          <Button
                            type="button"
                            variant="danger"
                            size="sm"
                            disabled={isBusy}
                            onClick={() => {
                              setConfirmRejectKey(key);
                              setInlineApproveKey(null);
                            }}
                          >
                            <span>Reject (verifier bug / invalid)</span>
                          </Button>
                        )}

                        <Button
                          type="button"
                          variant="primary"
                          size="sm"
                          disabled={isBusy}
                          onClick={() => {
                            setConfirmRejectKey(null);
                            if (item.isCanaryImpact) {
                              setModalItem(item);
                              setModalAuditChecked(false);
                              setModalTypedTarget("");
                            } else {
                              setInlineApproveKey(inlineApproveKey === key ? null : key);
                              setInlineAuditChecked(false);
                            }
                          }}
                        >
                          <ShieldCheck className="h-3.5 w-3.5" />
                          <span>Accept &amp; publish</span>
                        </Button>
                      </div>
                    </div>

                    {/* Inline confirmation strip for >=2^60 non-canary stepping stones */}
                    {inlineApproveKey === key && !item.isCanaryImpact && (
                      <div className="border-l-2 border-moss/70 bg-moss/[0.06] pl-3.5 pr-3 py-2.5 text-xs space-y-2">
                        <p className="text-ink-body">
                          Publishing reveals proof for <strong>{item.handle}</strong> with locked
                          elapsed time, updates Hall of Fame, purges caches, and queues an X draft
                          below for manual posting.
                        </p>
                        <label className="flex items-center gap-2 text-ink cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={inlineAuditChecked}
                            onChange={(e) => setInlineAuditChecked(e.target.checked)}
                            className="accent-oxblood cursor-pointer"
                          />
                          <span>
                            I verified this bundle offline with{" "}
                            <code className="font-mono">independent-verify-bundle.py</code>
                          </span>
                        </label>
                        <div className="flex items-center gap-2 pt-0.5">
                          <Button
                            type="button"
                            variant="primary"
                            size="sm"
                            disabled={!inlineAuditChecked || isBusy}
                            onClick={() => void executeApprove(item)}
                          >
                            <span>{isBusy ? "Publishing…" : "Confirm & publish"}</span>
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={isBusy}
                            onClick={() => {
                              setInlineApproveKey(null);
                              setInlineAuditChecked(false);
                            }}
                          >
                            <span>Cancel</span>
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      )}

      {/* Expandable Rejected Archive */}
      {rejectedCount > 0 && (
        <div className="border-y border-ink/12">
          <button
            type="button"
            onClick={() => setRejectedOpen((v) => !v)}
            aria-expanded={rejectedOpen}
            className="w-full py-2.5 flex items-center justify-between text-xs text-ink-muted hover:text-ink cursor-pointer"
          >
            <span>Rejected validation archive ({rejectedCount})</span>
            {rejectedOpen ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </button>

          {rejectedOpen && (
            <div className="pb-3 divide-y divide-ink/10 text-xs">
              {rejectedItems.map((item) => (
                <div
                  key={pendingKey(item)}
                  className="py-2 flex flex-wrap items-baseline justify-between gap-2"
                >
                  <div className="space-y-0.5">
                    <div className="font-mono text-ink">
                      #{item.id} · {item.kind === "special" ? item.specialSlug : item.curveId} ·{" "}
                      {item.handle}
                    </div>
                    {item.reviewerNote && (
                      <div className="text-ink-body">Note: {item.reviewerNote}</div>
                    )}
                  </div>
                  <div className="font-mono text-[11px] text-ink-muted">
                    {item.reviewedAtMs
                      ? new Date(item.reviewedAtMs).toISOString().slice(0, 19).replace("T", " ") +
                        " UTC"
                      : "rejected"}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 2-Factor Canary / Vault Breach Confirmation Modal */}
      {modalItem && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="canary-approve-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-ink/50 px-4 py-6"
        >
          <div className="w-full max-w-lg rounded-[3px] border border-crimson/40 border-l-[4px] border-l-crimson bg-paper-lift p-5 sm:p-6 space-y-4 shadow-lg">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <ShieldAlert className="h-5 w-5 text-crimson shrink-0 mt-0.5" />
                <div>
                  <h3
                    id="canary-approve-modal-title"
                    className="font-editorial text-[20px] font-medium text-crimson leading-snug"
                  >
                    Publish global canary breach?
                  </h3>
                  <p className="text-xs text-ink-secondary mt-0.5">
                    Receipt #{modalItem.id} ·{" "}
                    {modalItem.kind === "special"
                      ? modalItem.specialName
                      : modalItem.curveDisplayName}{" "}
                    · handle <code className="font-mono text-ink">{modalItem.handle}</code>
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close modal"
                onClick={() => setModalItem(null)}
                className="text-ink-muted hover:text-ink cursor-pointer p-1"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <ol className="list-decimal pl-5 space-y-1.5 text-xs text-ink-body leading-relaxed">
              <li>Flips the WatchfulCanary upside down across `/` and `/pairings`.</li>
              <li>Raises the global crimson CanaryBreachedBanner for all visitors.</li>
              <li>Publishes the proof and downloadable offline JSON bundle publicly.</li>
              <li>
                Unlocks the X breach draft in `/admin` (does not auto-post; requires a separate
                click on <strong>Post now</strong>).
              </li>
            </ol>

            <div className="space-y-3 border-t border-ink/12 pt-3 text-xs">
              <label className="flex items-start gap-2 text-ink cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={modalAuditChecked}
                  onChange={(e) => setModalAuditChecked(e.target.checked)}
                  className="accent-crimson mt-0.5 cursor-pointer"
                />
                <span>
                  I ran <code className="font-mono">independent-verify-bundle.py</code> offline and
                  verified the signature (fingerprint{" "}
                  <code className="font-mono">
                    {modalItem.signatureFingerprintSha256.slice(0, 16)}
                  </code>
                  ).
                </span>
              </label>

              <div className="space-y-1">
                <label htmlFor="canary-confirm-phrase" className="text-ink-secondary block">
                  Type <code className="font-mono text-crimson">{expectedModalPhrase}</code> to
                  confirm
                </label>
                <input
                  id="canary-confirm-phrase"
                  type="text"
                  value={modalTypedTarget}
                  onChange={(e) => setModalTypedTarget(e.target.value)}
                  placeholder={expectedModalPhrase}
                  autoComplete="off"
                  spellCheck={false}
                  className="w-full h-9 rounded-[3px] border border-ink/22 bg-paper px-3 font-mono text-xs text-ink placeholder:text-ink-faint focus:border-crimson outline-none"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setModalItem(null)}
              >
                <span>Cancel</span>
              </Button>
              <Button
                type="button"
                variant="danger"
                size="sm"
                disabled={!canConfirmModal || busyKey === pendingKey(modalItem)}
                onClick={() => void executeApprove(modalItem)}
              >
                <span>
                  {busyKey === pendingKey(modalItem)
                    ? "Publishing breach…"
                    : "Publish breach & flip canary"}
                </span>
              </Button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
