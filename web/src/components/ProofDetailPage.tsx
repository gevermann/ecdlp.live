import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Image as ImageIcon,
  RefreshCw,
  Share2,
  ShieldCheck,
} from "lucide-react";
import { CurveGlyph } from "@/components/CurveGlyph";
import { Pow2 } from "@/components/MathText";
import { Button } from "@/components/ui/button";
import {
  fetchProofBundle,
  proofBundleUrl,
  proofOgImageUrl,
  type ProofBundleResponse,
} from "@/lib/api";
import { verifyBeaconInBrowser, type BrowserBeaconVerification } from "@/lib/beaconVerify";
import { checkSignatureInBrowser, type BrowserCheckResult } from "@/lib/crypto";
import { formatDurationMs, formatReadableUtcDate } from "@/lib/format";
import { CURVE_PRESENTATION } from "@/lib/humanCopy";
import { useCopyFeedback } from "@/lib/useCopyFeedback";
import {
  DRAND_QUICKNET,
  getCurveMeta,
  getPublicKeyEncodingSpec,
  H2C_DERIVATION_VERSION,
  RFC9380_SPECS,
  type CurveId,
} from "@worker/curves";

function formatRecordedUtc(verifiedAtMs: number, fallbackIso: string): string {
  const dt = new Date(verifiedAtMs);
  if (!Number.isFinite(dt.getTime())) {
    return fallbackIso.replace("T", " ").replace(/\.\d+Z$/, " UTC").replace(/Z$/, " UTC");
  }
  const iso = dt.toISOString();
  return `${iso.slice(0, 10)} ${iso.slice(11, 19)} UTC`;
}

function formatClientMetaLabel(clientMeta: string | null): string | null {
  if (!clientMeta) return null;
  const trimmed = clientMeta.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("browser-wasm-mov")) return "browser MOV (WASM)";
  if (trimmed.startsWith("browser-wasm-rho")) return "browser rho (WASM)";
  return trimmed;
}

function secondaryCoordLabel(curveId: CurveId): string {
  if (curveId === "ed448") return "X448 Montgomery u (RFC 7748 §4.2 · 56B LE)";
  if (curveId === "curve125") return "Montgomery u = X - A/3 (Curve125 · 16B BE)";
  return "X25519 Montgomery u (RFC 7748 §4.1 · 32B LE)";
}

export function ProofDetailPage() {
  const { proofId: rawId } = useParams<{ proofId: string }>();
  const proofId = Number(rawId);
  const validId = Number.isInteger(proofId) && proofId >= 1;

  const [bundle, setBundle] = useState<ProofBundleResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(validId);
  const [error, setError] = useState<string | null>(
    validId ? null : "Invalid proof identifier."
  );

  const [beaconAudit, setBeaconAudit] = useState<BrowserBeaconVerification | null>(null);
  const [checkingBeacon, setCheckingBeacon] = useState<boolean>(false);
  const [sigAudit, setSigAudit] = useState<BrowserCheckResult | null>(null);
  const [checkingSig, setCheckingSig] = useState<boolean>(false);
  const [previewOpen, setPreviewOpen] = useState<boolean>(false);

  const { copiedKey, copy } = useCopyFeedback(1600);

  const runIndependentAudit = useCallback(
    async (data: ProofBundleResponse, signal?: AbortSignal) => {
      setCheckingSig(true);
      setCheckingBeacon(true);
      try {
        const sigRes = await checkSignatureInBrowser(
          data.curve.id,
          data.drand.round,
          data.drand.randomnessHex,
          data.proof.handle,
          data.proof.signatureHex
        );
        if (!signal?.aborted) setSigAudit(sigRes);
      } catch {
        if (!signal?.aborted) setSigAudit(null);
      } finally {
        if (!signal?.aborted) setCheckingSig(false);
      }

      try {
        const bRes = await verifyBeaconInBrowser(data.drand.utcDate, {
          round: data.drand.round,
          randomnessHex: data.drand.randomnessHex,
          signatureHex: data.drand.signatureHex,
        });
        if (!signal?.aborted) setBeaconAudit(bRes);
      } catch {
        if (!signal?.aborted) setBeaconAudit(null);
      } finally {
        if (!signal?.aborted) setCheckingBeacon(false);
      }
    },
    []
  );

  const load = useCallback(
    async (signal?: AbortSignal) => {
      if (!validId) return;
      setLoading(true);
      setError(null);
      setBeaconAudit(null);
      setSigAudit(null);
      setPreviewOpen(false);
      try {
        const res = await fetchProofBundle(proofId, signal);
        if (signal?.aborted) return;
        setBundle(res);
        void runIndependentAudit(res, signal);
      } catch (err) {
        if (signal?.aborted) return;
        setError(err instanceof Error ? err.message : "Could not load proof");
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [proofId, validId, runIndependentAudit]
  );

  useEffect(() => {
    const ac = new AbortController();
    void load(ac.signal);
    return () => ac.abort();
  }, [load]);

  useEffect(() => {
    if (!bundle) return;
    const meta = getCurveMeta(bundle.curve.id);
    const verb = meta.belowProductionLine ? "breached" : "solved";
    document.title = `${bundle.proof.handle} ${verb} ${bundle.curve.displayName} (${bundle.drand.utcDate} UTC) | ecdlp.live`;
  }, [bundle]);

  function handleDownloadPng() {
    if (!bundle) return;
    const downloadUrl = proofOgImageUrl(bundle.proof.id, { download: true });
    const a = document.createElement("a");
    a.href = downloadUrl;
    a.download = `ecdlp-proof-${bundle.proof.id}-${bundle.curve.id}-${bundle.proof.handle}.png`;
    a.click();
  }

  function handleCopyShareText() {
    if (!bundle) return;
    const pres = CURVE_PRESENTATION[bundle.curve.id];
    const meta = getCurveMeta(bundle.curve.id);
    const verb = meta.belowProductionLine ? "breached" : "solved";
    const siteOrigin =
      typeof window !== "undefined" ? window.location.origin : "https://ecdlp.live";
    const canonical = `${siteOrigin}/proof/${bundle.proof.id}`;
    const text = [
      `${bundle.proof.handle} ${verb} ${pres.curveName} (${pres.bandLabel} · ${bundle.drand.utcDate} UTC)`,
      `Solve time: ${formatDurationMs(bundle.proof.solveMs)}`,
      `Verified proof #${bundle.proof.id} · ${canonical}`,
    ].join("\n");
    copy("share-text", text);
  }

  const pres = bundle ? CURVE_PRESENTATION[bundle.curve.id] : null;
  const curveMeta = bundle ? getCurveMeta(bundle.curve.id) : null;
  const h2c = bundle ? RFC9380_SPECS[bundle.curve.id] : null;
  const enc = bundle ? getPublicKeyEncodingSpec(bundle.curve.id) : null;
  const workUnit = curveMeta
    ? curveMeta.expectedRhoOps.split(" ").slice(1).join(" ") || "ops"
    : "ops";
  const clientMetaLabel = bundle ? formatClientMetaLabel(bundle.proof.clientMeta) : null;
  const siteOrigin =
    typeof window !== "undefined" ? window.location.origin : "https://ecdlp.live";
  const canonicalUrl = validId ? `${siteOrigin}/proof/${proofId}` : `${siteOrigin}/`;

  return (
    <main className="mx-auto w-full max-w-[920px] flex-1 px-5 pt-6 sm:px-8 space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
        <Link
          to={curveMeta?.track === "pairing" ? "/pairings" : "/"}
          className="inline-flex items-center gap-1.5 py-1.5 text-ink-secondary hover:text-oxblood transition-colors"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>
            {curveMeta?.track === "pairing"
              ? "Back to pairing-friendly ladder"
              : "Back to leaderboard"}
          </span>
        </Link>

        {bundle && pres && (
          <Link
            to={`/curve/${bundle.curve.id}?date=${bundle.drand.utcDate}`}
            className="inline-flex items-center gap-1 py-1.5 font-medium text-oxblood hover:underline"
          >
            <span>Open {pres.curveName} ({bundle.drand.utcDate} UTC)</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        )}
      </div>

      {error && (
        <div className="border-y border-crimson/30 py-4 flex items-center justify-between gap-3 text-sm text-crimson">
          <span>{error}</span>
          {validId && (
            <Button variant="outline" size="sm" onClick={() => void load()}>
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Retry</span>
            </Button>
          )}
        </div>
      )}

      {loading && !bundle ? (
        <div className="space-y-4">
          <div className="h-52 rounded-[2px] bg-linen/45 animate-pulse" />
          <div className="h-44 rounded-[2px] bg-linen/30 animate-pulse" />
        </div>
      ) : bundle && pres && curveMeta && h2c && enc ? (
        <>
          {/* Archival Verified Result Specimen Plate */}
          <section
            aria-labelledby="proof-cert-heading"
            style={{
              backgroundImage: pres.rowWash,
            }}
            className="py-5 px-4 sm:py-6 sm:px-6 space-y-5"
          >
            <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
              <div className="space-y-2 min-w-0">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-muted tabular">
                  <span className="font-mono text-ink-secondary">Proof #{bundle.proof.id}</span>
                  <span>·</span>
                  <span>{formatReadableUtcDate(bundle.drand.utcDate)} UTC</span>
                  <span>·</span>
                  <span className="inline-flex items-center gap-1.5">
                    <CurveGlyph curveId={bundle.curve.id} color={pres.accent} size={13} />
                    <span style={{ color: pres.accent }} className="font-medium">
                      {pres.bandLabel}
                    </span>
                  </span>
                  <span>·</span>
                  <span className="font-medium text-ink">
                    <Pow2 exp={pres.log2Work} approx={pres.rhoApprox} suffix={workUnit} />
                  </span>
                  {bundle.isProductionCanaryBreach && (
                    <>
                      <span>·</span>
                      <span className="font-semibold text-crimson">Production canary breach</span>
                    </>
                  )}
                </div>

                <h1
                  id="proof-cert-heading"
                  className="font-editorial text-[26px] sm:text-[36px] font-medium tracking-[-0.02em] text-ink leading-[1.1]"
                >
                  <Link
                    to={`/solver/${encodeURIComponent(bundle.proof.handle)}`}
                    className="hover:text-oxblood underline decoration-ink/25 hover:decoration-oxblood underline-offset-[5px] decoration-[1px] transition-colors"
                  >
                    {bundle.proof.handle}
                  </Link>{" "}
                  <span className="italic font-normal text-ink-secondary">
                    {bundle.isProductionCanaryBreach ? "breached" : "solved"}
                  </span>{" "}
                  <Link
                    to={`/curve/${bundle.curve.id}`}
                    className="hover:text-oxblood transition-colors"
                  >
                    {pres.curveName}
                  </Link>
                </h1>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <Button
                  variant="primary"
                  size="sm"
                  className="min-h-[36px]"
                  onClick={() => copy("url", canonicalUrl)}
                >
                  {copiedKey === "url" ? (
                    <>
                      <Check className="h-3.5 w-3.5" />
                      <span>Copied link</span>
                    </>
                  ) : (
                    <>
                      <Share2 className="h-3.5 w-3.5" />
                      <span>Copy proof link</span>
                    </>
                  )}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="min-h-[36px] bg-paper-lift/90 hover:bg-paper-lift"
                  onClick={handleDownloadPng}
                >
                  <ImageIcon className="h-3.5 w-3.5" />
                  <span>Download PNG</span>
                </Button>
              </div>
            </div>

            {/* Official verified elapsed time + self-reported context */}
            <div
              style={{ borderLeftColor: pres.accent }}
              className="border-l-2 pl-4 py-0.5 flex flex-col sm:flex-row sm:items-end justify-between gap-3"
            >
              <div className="space-y-1">
                <div className="text-xs text-ink-muted">
                  Verified solve time · elapsed since 00:00 UTC
                </div>
                <div className="text-[28px] sm:text-[32px] font-semibold tracking-[-0.02em] leading-none text-ink tabular">
                  {formatDurationMs(bundle.proof.solveMs)}
                </div>
                {(bundle.proof.computeMsSelfReported !== null || clientMetaLabel) && (
                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 pt-0.5 text-xs text-ink-muted tabular">
                    {bundle.proof.computeMsSelfReported !== null && (
                      <span title="Unverified local compute time supplied by the submitter; official ranking uses verifiable elapsed time since 00:00 UTC">
                        Self-reported compute:{" "}
                        <span className="font-medium text-ink-body">
                          {formatDurationMs(bundle.proof.computeMsSelfReported)}
                        </span>
                      </span>
                    )}
                    {clientMetaLabel && (
                      <span>
                        Solver: <span className="text-ink-body">{clientMetaLabel}</span>
                      </span>
                    )}
                  </div>
                )}
              </div>

              <div className="text-xs text-ink-muted tabular sm:text-right space-y-0.5">
                <div>
                  Recorded{" "}
                  <span className="text-ink-secondary">
                    {formatRecordedUtc(bundle.proof.verifiedAtMs, bundle.proof.verifiedAtUtc)}
                  </span>
                </div>
                <div className="font-mono text-[11px]">
                  drand quicknet #{bundle.drand.round.toLocaleString("en-US")}
                </div>
              </div>
            </div>

            {/* Independent client-side verification states + quiet secondary exports */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2.5 border-t border-ink/12 text-xs">
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                <span className="inline-flex items-center gap-1.5 font-medium">
                  {checkingSig ? (
                    <>
                      <ShieldCheck className="h-4 w-4 text-ochre" />
                      <span className="text-ink-secondary">Verifying signature…</span>
                    </>
                  ) : sigAudit?.valid ? (
                    <span
                      title={`Verified locally in browser via ${sigAudit.engineLabel}`}
                      className="inline-flex items-center gap-1.5 text-moss"
                    >
                      <CheckCircle2 className="h-4 w-4 shrink-0" />
                      <span>
                        Signature verified{" "}
                        <span className="font-normal text-ink-muted tabular">
                          ({sigAudit.checkMs}ms)
                        </span>
                      </span>
                    </span>
                  ) : (
                    <>
                      <AlertCircle className="h-4 w-4 text-crimson" />
                      <span className="text-crimson">Signature check failed</span>
                    </>
                  )}
                </span>

                <span className="inline-flex items-center gap-1.5 font-medium">
                  {checkingBeacon ? (
                    <>
                      <ShieldCheck className="h-4 w-4 text-ochre" />
                      <span className="text-ink-secondary">Verifying drand BLS12-381…</span>
                    </>
                  ) : beaconAudit?.verified ? (
                    <span
                      title="Verified drand quicknet BLS12-381 threshold signature locally in browser"
                      className="inline-flex items-center gap-1.5 text-moss"
                    >
                      <CheckCircle2 className="h-4 w-4 shrink-0" />
                      <span>
                        drand BLS12-381 verified{" "}
                        <span className="font-normal text-ink-muted tabular">
                          ({beaconAudit.verifyMs}ms)
                        </span>
                      </span>
                    </span>
                  ) : (
                    <>
                      <AlertCircle className="h-4 w-4 text-crimson" />
                      <span className="text-crimson">Randomness check unavailable</span>
                    </>
                  )}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <button
                  type="button"
                  aria-expanded={previewOpen}
                  onClick={() => setPreviewOpen((v) => !v)}
                  className="editorial-link py-1 text-ink-secondary cursor-pointer"
                >
                  {previewOpen ? "Hide share card" : "Preview share card"}
                </button>
                <button
                  type="button"
                  onClick={handleCopyShareText}
                  className="editorial-link py-1 text-ink-secondary cursor-pointer"
                >
                  {copiedKey === "share-text" ? "Copied summary" : "Copy summary"}
                </button>
                <a
                  href={proofBundleUrl(bundle.proof.id)}
                  download
                  className="inline-flex items-center gap-1 py-1 text-oxblood font-medium hover:underline"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>JSON bundle</span>
                </a>
              </div>
            </div>
          </section>

          {previewOpen && (
            <section className="space-y-2 animate-reveal">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
                <span>1200×630 share card preview</span>
                <button
                  type="button"
                  onClick={handleDownloadPng}
                  className="editorial-link text-oxblood cursor-pointer"
                >
                  Download PNG
                </button>
              </div>
              <img
                src={proofOgImageUrl(bundle.proof.id)}
                alt={`Shareable verified proof card for ${bundle.proof.handle} solving ${pres.curveName}`}
                className="w-full rounded-[2px] border border-ink/15"
              />
            </section>
          )}

          {/* Full Cryptographic Evidence & Offline Verification Ledger (Booktabs) */}
          <section className="space-y-4 text-xs">
            <div className="space-y-2">
              <div aria-hidden="true" className="h-[1.5px] w-12 bg-ink/32" />
              <h2 className="font-editorial text-[22px] sm:text-[24px] font-medium tracking-[-0.015em] text-ink">
                Cryptographic evidence &amp; offline verification
              </h2>
            </div>

            <dl className="divide-y divide-ink/10 border-t-[1.5px] border-t-ink/24 border-b border-b-ink/18">
              {/* Signed payload */}
              <div className="py-3 grid grid-cols-1 md:grid-cols-[220px_minmax(0,1fr)] gap-x-6 gap-y-1">
                <dt className="flex items-center justify-between md:block font-sans text-ink-muted">
                  <span>Signed payload (UTF-8)</span>
                  <button
                    type="button"
                    onClick={() => copy("msg", bundle.proof.canonicalMessage)}
                    className="md:hidden inline-flex items-center gap-1 py-1 px-1 -my-1 text-ink-secondary hover:text-oxblood cursor-pointer"
                  >
                    {copiedKey === "msg" ? <Check className="h-3 w-3 text-moss" /> : <Copy className="h-3 w-3" />}
                    <span>{copiedKey === "msg" ? "Copied" : "Copy"}</span>
                  </button>
                </dt>
                <dd className="flex items-start justify-between gap-3 min-w-0">
                  <span className="font-mono text-[11.5px] text-oxblood [overflow-wrap:anywhere] select-all">
                    {bundle.proof.canonicalMessage}
                  </span>
                  <button
                    type="button"
                    onClick={() => copy("msg", bundle.proof.canonicalMessage)}
                    className="hidden md:inline-flex items-center gap-1 text-ink-secondary hover:text-oxblood shrink-0 cursor-pointer"
                  >
                    {copiedKey === "msg" ? <Check className="h-3 w-3 text-moss" /> : <Copy className="h-3 w-3" />}
                    <span>{copiedKey === "msg" ? "Copied" : "Copy"}</span>
                  </button>
                </dd>
              </div>

              {/* Public key Q */}
              <div className="py-3 grid grid-cols-1 md:grid-cols-[220px_minmax(0,1fr)] gap-x-6 gap-y-1">
                <dt className="space-y-0.5 font-sans">
                  <div className="flex items-center justify-between md:block text-ink-muted">
                    <span>Derived public key Q</span>
                    <button
                      type="button"
                      onClick={() => copy("q", bundle.curve.derivedPublicKey.compressedHex)}
                      className="md:hidden inline-flex items-center gap-1 py-1 px-1 -my-1 text-ink-secondary hover:text-oxblood cursor-pointer"
                    >
                      {copiedKey === "q" ? <Check className="h-3 w-3 text-moss" /> : <Copy className="h-3 w-3" />}
                      <span>{copiedKey === "q" ? "Copied" : "Copy Q"}</span>
                    </button>
                  </div>
                  <div className="font-mono text-[10.5px] text-ink-faint">
                    {enc.standard} · {enc.formatFormula}
                  </div>
                </dt>
                <dd className="space-y-2 min-w-0">
                  <div className="flex items-start justify-between gap-3 min-w-0">
                    <span className="font-mono text-[11.5px] text-ink [overflow-wrap:anywhere] select-all">
                      {bundle.curve.derivedPublicKey.compressedHex}
                    </span>
                    <button
                      type="button"
                      onClick={() => copy("q", bundle.curve.derivedPublicKey.compressedHex)}
                      className="hidden md:inline-flex items-center gap-1 text-ink-secondary hover:text-oxblood shrink-0 cursor-pointer"
                    >
                      {copiedKey === "q" ? <Check className="h-3 w-3 text-moss" /> : <Copy className="h-3 w-3" />}
                      <span>{copiedKey === "q" ? "Copied" : "Copy Q"}</span>
                    </button>
                  </div>

                  {bundle.curve.derivedPublicKey.x25519UHex && (
                    <div className="pt-1 border-t border-ink/8 space-y-0.5">
                      <div className="flex items-center justify-between gap-2 text-[11px] text-ink-muted">
                        <span>{secondaryCoordLabel(bundle.curve.id)}</span>
                        <button
                          type="button"
                          onClick={() => copy("u", bundle.curve.derivedPublicKey.x25519UHex!)}
                          className="inline-flex items-center gap-1 py-1 px-1 -my-1 text-ink-secondary hover:text-oxblood shrink-0 cursor-pointer"
                        >
                          {copiedKey === "u" ? <Check className="h-3 w-3 text-moss" /> : <Copy className="h-3 w-3" />}
                          <span>{copiedKey === "u" ? "Copied" : "Copy u"}</span>
                        </button>
                      </div>
                      <div className="font-mono text-[11px] text-ink-secondary [overflow-wrap:anywhere] select-all">
                        {bundle.curve.derivedPublicKey.x25519UHex}
                      </div>
                    </div>
                  )}
                </dd>
              </div>

              {/* Canonical signature */}
              <div className="py-3 grid grid-cols-1 md:grid-cols-[220px_minmax(0,1fr)] gap-x-6 gap-y-1">
                <dt className="space-y-0.5 font-sans">
                  <div className="flex items-center justify-between md:block text-ink-muted">
                    <span>Canonical signature</span>
                    <button
                      type="button"
                      onClick={() => copy("sig", bundle.proof.signatureHex)}
                      className="md:hidden inline-flex items-center gap-1 py-1 px-1 -my-1 text-ink-secondary hover:text-oxblood cursor-pointer"
                    >
                      {copiedKey === "sig" ? <Check className="h-3 w-3 text-moss" /> : <Copy className="h-3 w-3" />}
                      <span>{copiedKey === "sig" ? "Copied" : "Copy sig"}</span>
                    </button>
                  </div>
                  <div className="font-mono text-[10.5px] text-ink-faint">
                    {bundle.curve.sigScheme}
                  </div>
                </dt>
                <dd className="flex items-start justify-between gap-3 min-w-0">
                  <span className="font-mono text-[11.5px] text-ink [overflow-wrap:anywhere] select-all">
                    {bundle.proof.signatureHex}
                  </span>
                  <button
                    type="button"
                    onClick={() => copy("sig", bundle.proof.signatureHex)}
                    className="hidden md:inline-flex items-center gap-1 text-ink-secondary hover:text-oxblood shrink-0 cursor-pointer"
                  >
                    {copiedKey === "sig" ? <Check className="h-3 w-3 text-moss" /> : <Copy className="h-3 w-3" />}
                    <span>{copiedKey === "sig" ? "Copied" : "Copy sig"}</span>
                  </button>
                </dd>
              </div>

              {/* drand quicknet beacon */}
              <div className="py-3 grid grid-cols-1 md:grid-cols-[220px_minmax(0,1fr)] gap-x-6 gap-y-1.5">
                <dt className="space-y-0.5 font-sans">
                  <div className="text-ink-muted">drand quicknet beacon</div>
                  <div className="font-mono text-[10.5px] text-ink-faint tabular">
                    Round #{bundle.drand.round.toLocaleString("en-US")} · {bundle.drand.utcDate}
                  </div>
                  <div>
                    <a
                      href={`${DRAND_QUICKNET.endpoints[0]}/public/${bundle.drand.round}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] text-oxblood hover:underline"
                    >
                      <span>Inspect on drand.sh</span>
                      <ExternalLink className="h-2.5 w-2.5" />
                    </a>
                  </div>
                </dt>
                <dd className="space-y-2 min-w-0">
                  <div className="space-y-0.5">
                    <div className="flex items-center justify-between gap-2 text-[11px] text-ink-muted">
                      <span>Randomness seed (32B)</span>
                      <button
                        type="button"
                        onClick={() => copy("rand", bundle.drand.randomnessHex)}
                        className="inline-flex items-center gap-1 py-1 px-1 -my-1 text-ink-secondary hover:text-oxblood shrink-0 cursor-pointer"
                      >
                        {copiedKey === "rand" ? <Check className="h-3 w-3 text-moss" /> : <Copy className="h-3 w-3" />}
                        <span>{copiedKey === "rand" ? "Copied" : "Copy"}</span>
                      </button>
                    </div>
                    <div className="font-mono text-[11px] text-ink [overflow-wrap:anywhere] select-all">
                      {bundle.drand.randomnessHex}
                    </div>
                  </div>
                  <div className="space-y-0.5 pt-1 border-t border-ink/8">
                    <div className="flex items-center justify-between gap-2 text-[11px] text-ink-muted">
                      <span>BLS12-381 signature (48B G1)</span>
                      <button
                        type="button"
                        onClick={() => copy("bls", bundle.drand.signatureHex)}
                        className="inline-flex items-center gap-1 py-1 px-1 -my-1 text-ink-secondary hover:text-oxblood shrink-0 cursor-pointer"
                      >
                        {copiedKey === "bls" ? <Check className="h-3 w-3 text-moss" /> : <Copy className="h-3 w-3" />}
                        <span>{copiedKey === "bls" ? "Copied" : "Copy"}</span>
                      </button>
                    </div>
                    <div className="font-mono text-[11px] text-ink-secondary [overflow-wrap:anywhere] select-all">
                      {bundle.drand.signatureHex}
                    </div>
                  </div>
                </dd>
              </div>

              {/* RFC 9380 derivation */}
              <div className="py-3 grid grid-cols-1 md:grid-cols-[220px_minmax(0,1fr)] gap-x-6 gap-y-1">
                <dt className="space-y-0.5 font-sans">
                  <div className="text-ink-muted">RFC 9380 derivation</div>
                  <div className="font-mono text-[10.5px] text-ink-faint">
                    {bundle.derivation?.version ?? H2C_DERIVATION_VERSION} · {h2c.rfcSection}
                  </div>
                </dt>
                <dd className="space-y-1 min-w-0 font-mono text-[11.5px]">
                  <div className="text-ink [overflow-wrap:anywhere]">
                    {h2c.suiteId} (L={h2c.L}B, Z={h2c.zSigned})
                  </div>
                  <div className="flex items-start justify-between gap-3 text-[11px] text-ink-muted">
                    <span className="[overflow-wrap:anywhere] select-all">DST: {h2c.dst}</span>
                    <button
                      type="button"
                      onClick={() => copy("dst", h2c.dst)}
                      className="inline-flex items-center gap-1 py-1 px-1 -my-1 font-sans text-ink-secondary hover:text-oxblood shrink-0 cursor-pointer"
                    >
                      {copiedKey === "dst" ? <Check className="h-3 w-3 text-moss" /> : <Copy className="h-3 w-3" />}
                      <span>{copiedKey === "dst" ? "Copied" : "Copy DST"}</span>
                    </button>
                  </div>
                </dd>
              </div>
            </dl>

            {/* Offline Rust CLI verification command */}
            <div className="py-3.5 border-b border-ink/12 space-y-2 text-xs">
              <div className="flex flex-wrap items-baseline justify-between gap-2 font-sans text-ink-muted">
                <span>Verify completely offline with ecdlp-solver CLI</span>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                  <button
                    type="button"
                    onClick={() => copy("cli", bundle.offlineVerifyCommands.verifyWithRustCli)}
                    className="inline-flex items-center gap-1 py-1 -my-1 text-ink-secondary hover:text-oxblood cursor-pointer"
                  >
                    {copiedKey === "cli" ? (
                      <>
                        <Check className="h-3 w-3 text-moss" />
                        <span className="text-moss">Copied command</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" />
                        <span>Copy command</span>
                      </>
                    )}
                  </button>
                  <a
                    href="https://github.com/grittygrease/ecdlp.live/releases/latest"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 py-1 -my-1 editorial-link text-oxblood"
                  >
                    <span>Download prebuilt binary</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              </div>
              <pre className="border-l-2 border-ink/22 pl-3 py-1 font-mono text-[11px] leading-relaxed text-ink whitespace-pre-wrap [overflow-wrap:anywhere] select-all">
                {bundle.offlineVerifyCommands.verifyWithRustCli}
              </pre>
            </div>
          </section>
        </>
      ) : null}
    </main>
  );
}
