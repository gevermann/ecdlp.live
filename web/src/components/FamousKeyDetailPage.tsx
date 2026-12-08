import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, Navigate, useParams } from "react-router";
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Download,
  ExternalLink,
  RefreshCw,
  Send,
  ShieldCheck,
} from "lucide-react";
import { CurveGlyph } from "@/components/CurveGlyph";
import { Pow2, Sub } from "@/components/MathText";
import { Button } from "@/components/ui/button";
import {
  ApiError,
  fetchAnonHandle,
  fetchPendingStatus,
  fetchSpecialKeyDetail,
  getCachedAnonHandle,
  getSavedCustomHandle,
  saveCustomHandle,
  specialProofBundleUrl,
  submitSpecialProof,
  type BreachedCanaryAlert,
  type BreachedSpecialKeyAlert,
  type PendingStatusResponse,
  type SpecialKeyDetailResponse,
  type SpecialSubmitResponse,
} from "@/lib/api";
import { checkSpecialSignatureInBrowser, type BrowserCheckResult } from "@/lib/crypto";
import { cn, formatReadableUtcDate, middleTruncate } from "@/lib/format";
import { CURVE_PRESENTATION } from "@/lib/humanCopy";
import { useCopyFeedback } from "@/lib/useCopyFeedback";
import { getPublicKeyEncodingSpec, validateHandle } from "@worker/curves";
import { parsePublicKeyHex } from "@worker/crypto";
import {
  isSpecialKeySlug,
  specialCanonicalMessage,
  type SpecialKeySlug,
} from "@worker/specialKeys";

function renderVaultKeyName(name: string) {
  if (!name.includes("G₁")) return name;
  const parts = name.split("G₁");
  return (
    <>
      {parts[0]}G<Sub>1</Sub>
      {parts.slice(1).join("G₁")}
    </>
  );
}

interface FamousKeyDetailPageProps {
  onBreachedCanaries?: (breaches: BreachedCanaryAlert[]) => void;
  onBreachedSpecialKeys?: (breaches: BreachedSpecialKeyAlert[]) => void;
}

export function FamousKeyDetailPage({
  onBreachedCanaries,
  onBreachedSpecialKeys,
}: FamousKeyDetailPageProps) {
  const { slug: rawSlug } = useParams<{ slug: string }>();
  const validSlug: SpecialKeySlug | null =
    rawSlug && isSpecialKeySlug(rawSlug.toLowerCase())
      ? (rawSlug.toLowerCase() as SpecialKeySlug)
      : null;

  const [detail, setDetail] = useState<SpecialKeyDetailResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const [provenanceOpen, setProvenanceOpen] = useState<boolean>(false);
  const [submitDrawerOpen, setSubmitDrawerOpen] = useState<boolean>(false);
  const { copiedKey, copy } = useCopyFeedback();

  // Manual signature verification & submission form state
  const [handle, setHandle] = useState<string>(
    () => getSavedCustomHandle() ?? getCachedAnonHandle() ?? ""
  );
  const userEditedHandleRef = useRef<boolean>(Boolean(getSavedCustomHandle()));
  const [signatureHex, setSignatureHex] = useState<string>("");
  const [useCustomTestKey, setUseCustomTestKey] = useState<boolean>(false);
  const [customPubKeyHex, setCustomPubKeyHex] = useState<string>("");
  const [checking, setChecking] = useState<boolean>(false);
  const [checkResult, setCheckResult] = useState<BrowserCheckResult | null>(null);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitSuccess, setSubmitSuccess] = useState<SpecialSubmitResponse | null>(null);
  const [receiptPoll, setReceiptPoll] = useState<PendingStatusResponse | null>(null);
  const [pollingReceipt, setPollingReceipt] = useState<boolean>(false);

  // Per-proof inline local verification state
  const [proofChecks, setProofChecks] = useState<
    Record<number, { status: "checking" | "valid" | "invalid"; label?: string }>
  >({});

  useEffect(() => {
    if (!submitDrawerOpen || userEditedHandleRef.current || handle.trim().length > 0) return;
    let active = true;
    void fetchAnonHandle().then((anon) => {
      if (active && !userEditedHandleRef.current) {
        setHandle((cur) => (cur.trim().length > 0 ? cur : anon));
      }
    });
    return () => {
      active = false;
    };
  }, [submitDrawerOpen, handle]);

  const loadDetail = useCallback(
    async (signal?: AbortSignal) => {
      if (!validSlug) return;
      setLoading(true);
      setError(null);
      try {
        const res = await fetchSpecialKeyDetail(validSlug, signal);
        if (signal?.aborted) return;
        setDetail(res);
        onBreachedCanaries?.(res.breachedCanaries ?? []);
        onBreachedSpecialKeys?.(res.breachedSpecialKeys ?? []);
      } catch (err) {
        if (signal?.aborted) return;
        setError(err instanceof Error ? err.message : "Failed to load famous key details");
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [validSlug, onBreachedCanaries, onBreachedSpecialKeys]
  );

  useEffect(() => {
    setProvenanceOpen(false);
    setSubmitDrawerOpen(false);
    setSignatureHex("");
    setUseCustomTestKey(false);
    setCustomPubKeyHex("");
    setCheckResult(null);
    setSubmitError(null);
    setSubmitSuccess(null);
    setReceiptPoll(null);
    setProofChecks({});
  }, [validSlug]);

  useEffect(() => {
    const controller = new AbortController();
    void loadDetail(controller.signal);
    return () => controller.abort();
  }, [loadDetail]);

  // Independently validate on-curve + prime-order subgroup membership right in the browser
  const localKeyValid = useMemo(() => {
    if (!detail) return null;
    try {
      const parsed = parsePublicKeyHex(
        detail.specialKey.curveId,
        detail.specialKey.publicKey.compressedHex,
        0
      );
      return parsed.compressedHex === detail.specialKey.publicKey.compressedHex;
    } catch {
      return false;
    }
  }, [detail]);

  if (!validSlug) {
    return <Navigate to="/vault" replace />;
  }

  const safeHandle = handle.trim();
  const handleValid = validateHandle(safeHandle);
  const cleanedSig = signatureHex
    .trim()
    .replace(/^0x/i, "")
    .replace(/\s+/g, "")
    .toLowerCase();
  const sigHexCharsValid = cleanedSig.length === 0 || /^[0-9a-f]+$/.test(cleanedSig);
  const cleanedSigLenBytes =
    cleanedSig.length === 0
      ? 0
      : !sigHexCharsValid
        ? -2
        : cleanedSig.length % 2 !== 0
          ? -1
          : cleanedSig.length / 2;

  const cleanedCustomPk = customPubKeyHex
    .trim()
    .replace(/^0x/i, "")
    .replace(/\s+/g, "")
    .toLowerCase();
  const customPkInvalid =
    useCustomTestKey &&
    cleanedCustomPk.length > 0 &&
    (!/^[0-9a-f]+$/.test(cleanedCustomPk) || cleanedCustomPk.length % 2 !== 0);

  const messagePreview = specialCanonicalMessage(
    validSlug,
    handleValid ? safeHandle : "<handle>"
  );

  function updateUserHandle(next: string) {
    userEditedHandleRef.current = true;
    const cleaned = next.slice(0, 15);
    setHandle(cleaned);
    if (validateHandle(cleaned.trim())) {
      saveCustomHandle(cleaned.trim());
    }
    setCheckResult(null);
    setSubmitError(null);
  }

  async function handleLocalCheck() {
    if (!detail || !handleValid || cleanedSigLenBytes <= 0) return;
    setChecking(true);
    setCheckResult(null);
    setSubmitError(null);
    try {
      const pkHex =
        useCustomTestKey && customPubKeyHex.trim()
          ? customPubKeyHex.trim()
          : detail.specialKey.publicKey.compressedHex;
      const res = await checkSpecialSignatureInBrowser(
        detail.specialKey.slug,
        detail.specialKey.curveId,
        pkHex,
        safeHandle,
        signatureHex
      );
      setCheckResult(res);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Local verification failed");
    } finally {
      setChecking(false);
    }
  }

  async function handleSubmit() {
    if (!detail || !handleValid || cleanedSigLenBytes <= 0 || useCustomTestKey) return;
    setSubmitting(true);
    setSubmitError(null);
    setSubmitSuccess(null);
    setReceiptPoll(null);
    try {
      const res = await submitSpecialProof({
        slug: detail.specialKey.slug,
        handle: safeHandle,
        signatureHex,
        publicKeyHex: detail.specialKey.publicKey.compressedHex,
        clientMeta: "web-manual-special",
      });
      setSubmitSuccess(res);
      await loadDetail();
    } catch (err) {
      if (err instanceof ApiError) {
        setSubmitError(err.message);
      } else {
        setSubmitError(err instanceof Error ? err.message : "Submission failed");
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handlePollReceipt(token: string) {
    setPollingReceipt(true);
    try {
      const status = await fetchPendingStatus(token);
      setReceiptPoll(status);
      if (status.status !== "pending_validation") {
        await loadDetail();
      }
    } catch {
      // Keep previous receipt view if polling transiently fails
    } finally {
      setPollingReceipt(false);
    }
  }

  async function auditProofEntry(entryId: number, entryHandle: string, entrySig: string) {
    if (!detail) return;
    setProofChecks((prev) => ({ ...prev, [entryId]: { status: "checking" } }));
    try {
      const res = await checkSpecialSignatureInBrowser(
        detail.specialKey.slug,
        detail.specialKey.curveId,
        detail.specialKey.publicKey.compressedHex,
        entryHandle,
        entrySig
      );
      setProofChecks((prev) => ({
        ...prev,
        [entryId]: {
          status: res.valid ? "valid" : "invalid",
          label: res.valid ? `Valid (${res.engineLabel}, ${res.checkMs}ms)` : res.error ?? "Invalid",
        },
      }));
    } catch (err) {
      setProofChecks((prev) => ({
        ...prev,
        [entryId]: {
          status: "invalid",
          label: err instanceof Error ? err.message : "Verification error",
        },
      }));
    }
  }

  const special = detail?.specialKey ?? null;
  const pres = special ? CURVE_PRESENTATION[special.curveId] : null;
  const encoding = special ? getPublicKeyEncodingSpec(special.curveId) : null;
  const isOddY =
    special !== null &&
    special.curveId !== "ed25519" &&
    special.publicKey.compressedHex.startsWith("03");
  const workUnit = special
    ? special.curve.expectedRhoOps.split(" ").slice(1).join(" ") || "ops"
    : "ops";

  return (
    <main className="mx-auto w-full max-w-[920px] flex-1 px-5 pt-5 sm:px-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
        <Link
          to="/vault"
          className="inline-flex items-center gap-1.5 py-1.5 text-ink-secondary hover:text-oxblood transition-colors"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back to The Vault</span>
        </Link>

        {special && (
          <Link
            to={`/curve/${special.curveId}`}
            className="editorial-link text-ink-secondary hover:text-oxblood"
          >
            Daily {special.curve.displayName} challenge →
          </Link>
        )}
      </div>

      {error && (
        <div className="border-y border-crimson/30 py-4 flex items-center justify-between gap-4 text-sm text-crimson">
          <span>{error}</span>
          <Button variant="outline" size="sm" onClick={() => void loadDetail()}>
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Retry</span>
          </Button>
        </div>
      )}

      {loading && !special ? (
        <div className="space-y-4">
          <div className="h-8 w-72 bg-linen/50 animate-pulse rounded-[2px]" />
          <div className="h-28 w-full bg-linen/35 animate-pulse rounded-[2px]" />
        </div>
      ) : special && pres && encoding ? (
        <>
          <section className="space-y-2.5">
            <div className="flex items-center gap-2.5">
              <CurveGlyph curveId={special.curveId} color={pres.accent} size={20} />
              <h1 className="font-editorial text-[26px] sm:text-[34px] font-medium tracking-[-0.02em] leading-[1.12] text-ink">
                {renderVaultKeyName(special.name)}
              </h1>
            </div>

            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-ink-secondary">
              <Link
                to={`/curve/${special.curveId}`}
                style={{ color: pres.accent }}
                className="font-medium hover:underline underline-offset-2"
              >
                {pres.curveName}
              </Link>
              <span className="text-ink-faint">·</span>
              <span className="tabular">{special.year}</span>
              <span className="text-ink-faint">·</span>
              <span className="tabular">
                <Pow2 exp={pres.log2Work} approx={pres.rhoApprox} suffix={workUnit} />
              </span>
              <span aria-hidden="true" className="hidden sm:inline text-ink-faint">
                ·
              </span>
              <a
                href={special.sourceUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 editorial-link text-ink-secondary hover:text-oxblood"
              >
                <span>{special.sourceLabel}</span>
                <ExternalLink className="h-3 w-3 shrink-0" />
              </a>
            </div>

            <p className="text-sm leading-relaxed text-ink-body max-w-[70ch]">
              {special.provenanceSummary}
            </p>
          </section>

          {/* Signature curve-tinted Public Key Q specimen band */}
          <section
            aria-labelledby="special-pubkey-heading"
            style={{
              backgroundImage: pres.rowWash,
            }}
            className="px-4 py-3.5 sm:px-5 sm:py-4 space-y-2.5"
          >
            <div className="flex items-center justify-between gap-3">
              <h2 id="special-pubkey-heading" className="text-sm font-semibold text-ink">
                Public key Q
              </h2>

              <button
                type="button"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-secondary hover:text-oxblood transition-colors cursor-pointer py-1"
                onClick={() => copy("pk", special.publicKey.compressedHex)}
              >
                {copiedKey === "pk" ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-moss" />
                    <span className="text-moss">Copied Q</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    <span>Copy Q</span>
                  </>
                )}
              </button>
            </div>

            <div
              data-testid="special-public-key"
              className="font-mono text-[13.5px] sm:text-[17px] leading-[1.45] sm:leading-[1.5] font-medium text-ink [overflow-wrap:anywhere] select-all"
            >
              {special.publicKey.compressedHex}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-xs text-ink-secondary">
              <div>
                {localKeyValid === true ? (
                  <span
                    title="Your browser parsed Q and verified it lies on the curve in the prime-order subgroup"
                    className="inline-flex items-center gap-1 font-medium text-moss"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                    <span>On-curve · prime-order subgroup</span>
                  </span>
                ) : localKeyValid === false ? (
                  <span className="inline-flex items-center gap-1 font-medium text-crimson">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                    <span>Local point validation failed</span>
                  </span>
                ) : null}
              </div>

              <button
                type="button"
                onClick={() => setProvenanceOpen((v) => !v)}
                aria-expanded={provenanceOpen}
                className="inline-flex items-center gap-1 py-0.5 text-ink-secondary hover:text-oxblood transition-colors cursor-pointer whitespace-nowrap"
              >
                <span className="editorial-link">Encoding &amp; provenance</span>
                {provenanceOpen ? (
                  <ChevronUp className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" />
                )}
              </button>
            </div>

            {provenanceOpen && (
              <div className="animate-reveal pt-3 border-t border-ink/12 space-y-3 text-xs">
                <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                  <span className="font-mono text-[11.5px] font-medium text-ink">
                    {encoding.standard} · {encoding.formatFormula}
                  </span>
                  <span className="text-ink-secondary">
                    {special.curve.sigScheme}
                    {special.curveId !== "ed25519"
                      ? ` · prefix ${isOddY ? "03 (odd y)" : "02 (even y)"}`
                      : ""}
                  </span>
                </div>

                {special.nativeEncodingLabel && special.nativeEncodingValue && (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-xs text-ink-muted">
                      <span>{special.nativeEncodingLabel}</span>
                      <button
                        type="button"
                        onClick={() => copy("native", special.nativeEncodingValue!)}
                        className="editorial-link text-ink-secondary cursor-pointer py-0.5"
                      >
                        {copiedKey === "native" ? "Copied" : "Copy"}
                      </button>
                    </div>
                    <div className="font-mono text-[11.5px] text-ink [overflow-wrap:anywhere] select-all">
                      {special.nativeEncodingValue}
                    </div>
                  </div>
                )}

                {special.publicKey.uncompressedHex && (
                  <>
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-xs text-ink-muted">
                        <span>
                          Uncompressed SEC 1 (04 || X || Y · {encoding.uncompressedBytes}B)
                        </span>
                        <button
                          type="button"
                          onClick={() => copy("uncomp", special.publicKey.uncompressedHex!)}
                          className="editorial-link text-ink-secondary cursor-pointer py-0.5"
                        >
                          {copiedKey === "uncomp" ? "Copied" : "Copy"}
                        </button>
                      </div>
                      <div className="font-mono text-[11.5px] text-ink-body [overflow-wrap:anywhere] select-all">
                        {special.publicKey.uncompressedHex}
                      </div>
                    </div>

                    <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-2">
                      <div className="border-l-2 border-ink/16 pl-3 py-0.5 space-y-0.5">
                        <dt className="text-ink-muted">X coordinate</dt>
                        <dd className="font-mono text-[11.5px] text-ink [overflow-wrap:anywhere] select-all">
                          0x{special.publicKey.xHex}
                        </dd>
                      </div>
                      {special.publicKey.yHex && (
                        <div className="border-l-2 border-ink/16 pl-3 py-0.5 space-y-0.5">
                          <dt className="text-ink-muted">Y coordinate</dt>
                          <dd className="font-mono text-[11.5px] text-ink [overflow-wrap:anywhere] select-all">
                            0x{special.publicKey.yHex}
                          </dd>
                        </div>
                      )}
                    </dl>
                  </>
                )}

                {special.publicKey.x25519UHex && (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-xs text-ink-muted">
                      <span>X25519 Montgomery u (RFC 7748 §4.1 · 32B LE)</span>
                      <button
                        type="button"
                        onClick={() => copy("x25519", special.publicKey.x25519UHex!)}
                        className="editorial-link text-ink-secondary cursor-pointer py-0.5"
                      >
                        {copiedKey === "x25519" ? "Copied" : "Copy"}
                      </button>
                    </div>
                    <div className="font-mono text-[11.5px] text-ink-body [overflow-wrap:anywhere] select-all">
                      {special.publicKey.x25519UHex}
                    </div>
                  </div>
                )}

                <div className="space-y-1">
                  <div className="flex items-center justify-between text-xs text-ink-muted">
                    <span>Independent source check</span>
                    <button
                      type="button"
                      onClick={() => copy("cmd", special.verifyCommand)}
                      className="editorial-link text-ink-secondary cursor-pointer py-0.5"
                    >
                      {copiedKey === "cmd" ? "Copied" : "Copy command"}
                    </button>
                  </div>
                  <pre className="font-mono text-[11px] leading-relaxed text-ink border-y border-ink/12 bg-paper-lift/65 px-3 py-2 whitespace-pre-wrap [overflow-wrap:anywhere] select-all">
                    {special.verifyCommand}
                  </pre>
                </div>
              </div>
            )}
          </section>

          {/* Verified Proofs Section */}
          <section aria-label="Verified proofs" className="space-y-3">
            {(special.pendingValidationCount ?? 0) > 0 && (
              <div
                data-testid="pending-validation-callout"
                className="border-l-2 border-ochre/70 bg-ochre/[0.06] pl-3.5 pr-3 py-2.5 text-xs space-y-1"
              >
                <div className="font-medium text-ochre inline-flex items-center gap-1.5">
                  <Clock className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    {special.pendingValidationCount === 1
                      ? "1 submission pending offline validation"
                      : `${special.pendingValidationCount} submissions pending offline validation`}
                  </span>
                </div>
                <p className="text-ink-body leading-relaxed">
                  Passed initial server verification with timestamp locked. Held for independent
                  offline verification before publishing or raising a site-wide canary alert.
                </p>
              </div>
            )}

            {detail && detail.entries.length === 0 ? (
              <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
                <h2 className="font-editorial text-[20px] font-medium tracking-[-0.015em] text-ink">
                  Verified proofs
                </h2>
                <span className="text-ink-muted italic font-editorial">
                  No published solution yet.
                </span>
              </div>
            ) : detail ? (
              <>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className="font-editorial text-[20px] font-medium tracking-[-0.015em] text-crimson">
                    Verified proofs ({detail.entries.length})
                  </h2>
                  <span className="text-xs text-ink-secondary">
                    {special.breachInterpretation}
                  </span>
                </div>

                <div className="border-y border-crimson/25 divide-y divide-ink/10">
                  {detail.entries.map((entry) => {
                    const check = proofChecks[entry.id];
                    const utcDate = new Date(entry.verifiedAtMs).toISOString().slice(0, 10);
                    return (
                      <div
                        key={entry.id}
                        className="py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs"
                      >
                        <div className="space-y-0.5 min-w-0">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span className="font-semibold text-ink">{entry.handle}</span>
                            <span className="text-ink-muted tabular">
                              Proof #{entry.id} · {formatReadableUtcDate(utcDate)} UTC
                            </span>
                            {entry.verifiedBy && (
                              <span className="text-ink-faint font-mono text-[11px]">
                                ({entry.verifiedBy})
                              </span>
                            )}
                          </div>
                          <div className="font-mono text-[11.5px] text-ink-secondary">
                            {middleTruncate(entry.signatureHex, 18, 14)}
                          </div>
                          {check?.label && (
                            <div
                              className={cn(
                                "text-[11.5px] font-medium",
                                check.status === "valid" ? "text-moss" : "text-crimson"
                              )}
                            >
                              {check.label}
                            </div>
                          )}
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={check?.status === "checking"}
                            onClick={() =>
                              void auditProofEntry(entry.id, entry.handle, entry.signatureHex)
                            }
                          >
                            <ShieldCheck className="h-3.5 w-3.5" />
                            <span>
                              {check?.status === "checking"
                                ? "Checking…"
                                : check?.status === "valid"
                                  ? "Verified"
                                  : "Verify locally"}
                            </span>
                          </Button>
                          <a
                            href={specialProofBundleUrl(entry.id)}
                            download
                            className="inline-flex h-8 items-center gap-1.5 rounded-[2px] border border-ink/18 px-2.5 text-xs text-ink-secondary hover:text-oxblood hover:border-oxblood/40 transition-colors"
                          >
                            <Download className="h-3.5 w-3.5" />
                            <span>Bundle</span>
                          </a>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            ) : null}
          </section>

          {/* Shelved Manual Submission Drawer — exact structural parity with /curve/:id */}
          <section
            aria-label="Manual signature verification and submission"
            className="border-y border-ink/12"
          >
            <button
              type="button"
              aria-expanded={submitDrawerOpen}
              onClick={() => setSubmitDrawerOpen((v) => !v)}
              className="w-full flex items-center justify-between gap-3 py-3.5 text-left hover:text-oxblood transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <ShieldCheck className="h-3.5 w-3.5 text-oxblood shrink-0" />
                <span className="text-sm font-medium text-ink">
                  Submit a signature manually
                </span>
              </div>
              {submitDrawerOpen ? (
                <ChevronUp className="h-4 w-4 text-ink-faint shrink-0" />
              ) : (
                <ChevronDown className="h-4 w-4 text-ink-faint shrink-0" />
              )}
            </button>

            {submitDrawerOpen && (
              <div className="animate-reveal pb-5 pt-1">
                <div className="border-l-2 border-ink/18 pl-4 space-y-4">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <label htmlFor="special-handle" className="text-ink-subtle">
                        Handle (no @)
                      </label>
                      <span className="text-xs text-ink-faint tabular">
                        {safeHandle.length}/15
                      </span>
                    </div>
                    <input
                      id="special-handle"
                      type="text"
                      maxLength={15}
                      pattern="[A-Za-z0-9_]{1,15}"
                      value={handle}
                      onChange={(e) => updateUserHandle(e.target.value)}
                      placeholder="satoshi"
                      autoComplete="off"
                      spellCheck={false}
                      className="w-full h-9 rounded-[2px] border border-ink/22 bg-paper px-3 text-sm text-ink placeholder:text-ink-muted focus:border-oxblood"
                    />
                    {!handleValid && handle.length > 0 && (
                      <p className="text-xs text-crimson">
                        1 to 15 ASCII letters, digits, or underscores only.
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 border-l-2 border-oxblood/45 bg-paper-lift/65 pl-3 pr-2.5 py-2 text-xs">
                    <div className="min-w-0 flex-1">
                      <span className="text-ink-faint mr-2">Sign UTF-8 message:</span>
                      <span className="font-mono text-oxblood [overflow-wrap:anywhere] select-all">
                        {messagePreview}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => copy("msg", messagePreview)}
                      className="editorial-link py-1 -my-1 text-xs text-ink-subtle shrink-0 cursor-pointer"
                    >
                      {copiedKey === "msg" ? "Copied" : "Copy"}
                    </button>
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <label htmlFor="special-sig" className="text-ink-subtle">
                        Signature hex (
                        {special.curveId === "ed25519"
                          ? "64B canonical RFC 8032 R||S"
                          : `${special.curve.sigBytes}B IEEE P1363 r||s, low-s`}
                        )
                      </label>
                      <span
                        className={cn(
                          "text-xs tabular",
                          cleanedSigLenBytes === -2 ? "text-crimson font-medium" : "text-ink-faint"
                        )}
                      >
                        {cleanedSigLenBytes > 0
                          ? `${cleanedSigLenBytes}B`
                          : cleanedSigLenBytes === -2
                            ? "invalid hex"
                            : cleanedSigLenBytes === -1
                              ? "odd hex"
                              : `expect ${special.curve.sigBytes}B`}
                      </span>
                    </div>
                    <textarea
                      id="special-sig"
                      rows={2}
                      maxLength={512}
                      value={signatureHex}
                      onChange={(e) => {
                        setSignatureHex(e.target.value.slice(0, 512));
                        setCheckResult(null);
                        setSubmitError(null);
                      }}
                      placeholder={`Paste ${special.curve.sigBytes * 2}-char hex signature…`}
                      autoComplete="off"
                      spellCheck={false}
                      className="w-full rounded-[2px] border border-ink/22 bg-paper p-2.5 font-mono text-xs text-ink placeholder:text-ink-muted focus:border-oxblood resize-y [overflow-wrap:anywhere]"
                    />
                  </div>

                  <div className="space-y-2">
                    <label className="inline-flex items-center gap-2 text-xs text-ink-subtle cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={useCustomTestKey}
                        onChange={(e) => {
                          setUseCustomTestKey(e.target.checked);
                          setCheckResult(null);
                          setSubmitError(null);
                        }}
                        className="accent-oxblood cursor-pointer"
                      />
                      <span>Verify against a custom test public key Q (dry run only)</span>
                    </label>

                    {useCustomTestKey && (
                      <div className="space-y-1">
                        <label htmlFor="vault-test-pk" className="sr-only">
                          Custom test public key hex
                        </label>
                        <input
                          id="vault-test-pk"
                          type="text"
                          maxLength={512}
                          value={customPubKeyHex}
                          onChange={(e) => {
                            setCustomPubKeyHex(e.target.value.slice(0, 512));
                            setCheckResult(null);
                            setSubmitError(null);
                          }}
                          placeholder="Paste test public key hex…"
                          autoComplete="off"
                          spellCheck={false}
                          className="w-full h-9 rounded-[2px] border border-ink/22 bg-paper px-3 font-mono text-xs text-ink placeholder:text-ink-muted focus:border-oxblood"
                        />
                        {customPkInvalid && (
                          <p className="text-xs text-crimson">
                            Public key must be even-length hexadecimal.
                          </p>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={
                        checking ||
                        !handleValid ||
                        cleanedSigLenBytes <= 0 ||
                        (useCustomTestKey && (cleanedCustomPk.length === 0 || customPkInvalid))
                      }
                      onClick={() => void handleLocalCheck()}
                    >
                      <ShieldCheck className="h-3.5 w-3.5" />
                      <span>{checking ? "Checking…" : "Check locally"}</span>
                    </Button>

                    {!useCustomTestKey && (
                      <Button
                        type="button"
                        variant="primary"
                        size="sm"
                        disabled={submitting || !handleValid || cleanedSigLenBytes <= 0}
                        onClick={() => void handleSubmit()}
                      >
                        <Send className="h-3.5 w-3.5" />
                        <span>{submitting ? "Verifying…" : "Verify & Submit"}</span>
                      </Button>
                    )}
                  </div>

                  {checkResult && (
                    <div
                      className={cn(
                        "border-l-2 pl-3 pr-2.5 py-2 text-xs",
                        checkResult.valid
                          ? "border-moss/75 bg-moss/[0.06] text-moss"
                          : "border-crimson/75 bg-crimson/[0.06] text-crimson"
                      )}
                    >
                      {checkResult.valid ? (
                        <span>
                          Valid signature ({checkResult.engineLabel}, {checkResult.checkMs}ms)
                          {useCustomTestKey ? " (dry run against custom key)." : "."}
                        </span>
                      ) : (
                        <span>{checkResult.error ?? "Signature verification failed."}</span>
                      )}
                    </div>
                  )}

                  {submitSuccess && submitSuccess.status === "pending_validation" && (
                    <div
                      data-testid="pending-receipt"
                      className="border-l-2 border-ochre/75 bg-ochre/[0.07] pl-3.5 pr-3 py-3 text-xs space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="font-medium text-ochre inline-flex items-center gap-1.5">
                          <Clock className="h-3.5 w-3.5 shrink-0" />
                          <span>
                            Receipt #{submitSuccess.receipt.id} · Pending offline validation
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              copy(
                                "receipt",
                                [
                                  `ecdlp.live Vault Receipt #${submitSuccess.receipt.id}`,
                                  `Target: ${special.name} (${special.slug})`,
                                  `Handle: ${submitSuccess.receipt.handle}`,
                                  `Locked UTC: ${new Date(submitSuccess.receipt.verifiedAtMs).toISOString()}`,
                                  `Signature SHA-256: ${submitSuccess.receipt.signatureSha256}`,
                                  `Status token: ${submitSuccess.receipt.receiptToken}`,
                                ].join("\n")
                              )
                            }
                            className="editorial-link text-ink-secondary hover:text-oxblood cursor-pointer"
                          >
                            {copiedKey === "receipt" ? "Copied receipt" : "Copy receipt"}
                          </button>
                          <button
                            type="button"
                            disabled={pollingReceipt}
                            onClick={() =>
                              void handlePollReceipt(submitSuccess.receipt.receiptToken)
                            }
                            className="editorial-link text-ochre cursor-pointer"
                          >
                            {pollingReceipt ? "Checking…" : "Check status"}
                          </button>
                        </div>
                      </div>
                      <p className="text-ink-body leading-relaxed">
                        Signature passed server verification for {special.name}. Your submission
                        timestamp (
                        <span className="font-mono text-ink">
                          {new Date(submitSuccess.receipt.verifiedAtMs)
                            .toISOString()
                            .replace("T", " ")
                            .slice(0, 19)}{" "}
                          UTC
                        </span>
                        ) is locked. All Vault submissions undergo independent offline verification
                        before publishing or flipping the global canary.
                      </p>
                      <div className="font-mono text-[11px] text-ink-muted">
                        Fingerprint: {submitSuccess.receipt.signatureSha256.slice(0, 16)}
                      </div>
                      {receiptPoll && (
                        <div className="pt-1 border-t border-ochre/20 text-[11.5px] text-ink-secondary">
                          Current status:{" "}
                          <strong className="text-ink">{receiptPoll.status}</strong>
                          {receiptPoll.status === "approved" && receiptPoll.acceptedSubmissionId && (
                            <span className="ml-1.5 text-moss">
                              Published as proof #{receiptPoll.acceptedSubmissionId}.
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {submitSuccess && submitSuccess.status !== "pending_validation" && (
                    <div className="border-l-2 border-crimson/70 bg-crimson/[0.06] pl-3.5 pr-3 py-2.5 text-xs text-crimson space-y-1">
                      <div className="font-semibold">
                        Proof #{submitSuccess.submission.id} recorded for {special.name}. Global
                        canary flipped.
                      </div>
                      <a
                        href={specialProofBundleUrl(submitSuccess.submission.id)}
                        download
                        className="inline-flex items-center gap-1 underline underline-offset-2"
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span>Download offline verification bundle</span>
                      </a>
                    </div>
                  )}

                  {submitError && <p className="text-xs text-crimson">{submitError}</p>}
                </div>
              </div>
            )}
          </section>
        </>
      ) : null}
    </main>
  );
}
