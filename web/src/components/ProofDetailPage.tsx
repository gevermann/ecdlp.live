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
  Image as ImageIcon,
  RefreshCw,
  Share2,
  ShieldCheck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  fetchProofBundle,
  proofBundleUrl,
  type ProofBundleResponse,
} from "@/lib/api";
import { verifyBeaconInBrowser, type BrowserBeaconVerification } from "@/lib/beaconVerify";
import { checkSignatureInBrowser, type BrowserCheckResult } from "@/lib/crypto";
import { formatDurationMs, formatReadableUtcDate } from "@/lib/format";
import { CURVE_PRESENTATION } from "@/lib/humanCopy";
import { renderVerifiedResultShareCard } from "@/lib/shareCardCanvas";
import { useCopyFeedback } from "@/lib/useCopyFeedback";
import {
  getPublicKeyEncodingSpec,
  H2C_DERIVATION_VERSION,
  RFC9380_SPECS,
} from "@worker/curves";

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
  const [sharePreviewUrl, setSharePreviewUrl] = useState<string | null>(null);

  const { copiedKey, copy } = useCopyFeedback(1600);

  const runIndependentAudit = useCallback(async (data: ProofBundleResponse) => {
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
      setSigAudit(sigRes);
    } catch {
      setSigAudit(null);
    } finally {
      setCheckingSig(false);
    }

    try {
      const bRes = await verifyBeaconInBrowser(data.drand.utcDate, {
        round: data.drand.round,
        randomnessHex: data.drand.randomnessHex,
        signatureHex: data.drand.signatureHex,
      });
      setBeaconAudit(bRes);
    } catch {
      setBeaconAudit(null);
    } finally {
      setCheckingBeacon(false);
    }
  }, []);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      if (!validId) return;
      setLoading(true);
      setError(null);
      setBeaconAudit(null);
      setSigAudit(null);
      setSharePreviewUrl(null);
      try {
        const res = await fetchProofBundle(proofId, signal);
        if (signal?.aborted) return;
        setBundle(res);
        void runIndependentAudit(res);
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

  function handleDownloadPng() {
    if (!bundle) return;
    const dataUrl = renderVerifiedResultShareCard({
      proofId: bundle.proof.id,
      curveId: bundle.curve.id,
      handle: bundle.proof.handle,
      utcDate: bundle.drand.utcDate,
      round: bundle.drand.round,
      solveMs: bundle.proof.solveMs,
      computeMs: bundle.proof.computeMsSelfReported,
      publicKeyHex: bundle.curve.derivedPublicKey.compressedHex,
      signatureHex: bundle.proof.signatureHex,
      derivationVersion:
        bundle.derivation?.version ??
        bundle.curve.derivedPublicKey.derivationVersion ??
        H2C_DERIVATION_VERSION,
      signatureVerified: sigAudit?.valid,
      randomnessVerified: beaconAudit?.verified,
    });
    setSharePreviewUrl(dataUrl);
    const a = document.createElement("a");
    a.href = dataUrl;
    a.download = `ecdlp-proof-${bundle.proof.id}-${bundle.curve.id}-${bundle.proof.handle}.png`;
    a.click();
  }

  function handleCopyShareText() {
    if (!bundle) return;
    const pres = CURVE_PRESENTATION[bundle.curve.id];
    const siteOrigin =
      typeof window !== "undefined" ? window.location.origin : "https://ecdlp.live";
    const canonical = `${siteOrigin}/proof/${bundle.proof.id}`;
    const text = [
      `${bundle.proof.handle} solved ${pres.curveName} (${pres.bandLabel} · ${bundle.drand.utcDate} UTC)`,
      `Solve time: ${formatDurationMs(bundle.proof.solveMs)}`,
      `Verified proof #${bundle.proof.id} · ${canonical}`,
    ].join("\n");
    copy("share-text", text);
  }

  const pres = bundle ? CURVE_PRESENTATION[bundle.curve.id] : null;
  const h2c = bundle ? RFC9380_SPECS[bundle.curve.id] : null;
  const enc = bundle ? getPublicKeyEncodingSpec(bundle.curve.id) : null;
  const siteOrigin =
    typeof window !== "undefined" ? window.location.origin : "https://ecdlp.live";
  const canonicalUrl = validId ? `${siteOrigin}/proof/${proofId}` : `${siteOrigin}/`;

  return (
    <main className="mx-auto w-full max-w-[920px] flex-1 px-5 pt-6 sm:px-8 space-y-7">
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 py-1.5 text-ink-secondary hover:text-oxblood transition-colors"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back to leaderboard</span>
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
          <div className="h-48 rounded-[3px] bg-linen/45 animate-pulse" />
          <div className="h-32 rounded-[3px] bg-linen/35 animate-pulse" />
        </div>
      ) : bundle && pres && h2c && enc ? (
        <>
          {/* Archival Verified Result Specimen Plate */}
          <section
            aria-labelledby="proof-cert-heading"
            style={{
              backgroundImage: pres.rowWash,
              borderTopColor: pres.accent,
            }}
            className="border-t-[3px] border-b border-b-ink/14 py-5 px-4 sm:py-6 sm:px-5 space-y-5"
          >
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="space-y-1.5 min-w-0">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-muted tabular">
                  <span>Proof #{bundle.proof.id}</span>
                  <span>·</span>
                  <span>{formatReadableUtcDate(bundle.drand.utcDate)} UTC</span>
                </div>

                <h1
                  id="proof-cert-heading"
                  className="font-editorial text-2xl sm:text-[34px] font-medium tracking-[-0.02em] text-ink leading-tight"
                >
                  <Link
                    to={`/solver/${encodeURIComponent(bundle.proof.handle)}`}
                    className="hover:text-oxblood underline decoration-ink/25 hover:decoration-oxblood underline-offset-[5px] decoration-[1px] transition-colors"
                  >
                    {bundle.proof.handle}
                  </Link>{" "}
                  solved {pres.curveName}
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
                  <span>Download PNG card</span>
                </Button>
              </div>
            </div>

            {/* Official verified elapsed time */}
            <div className="rounded-[3px] border border-ink/15 bg-paper-lift px-4 py-3 flex flex-wrap items-baseline justify-between gap-2">
              <div className="space-y-0.5">
                <div className="text-xs text-ink-muted">
                  Solve time
                </div>
                <div className="text-2xl font-semibold text-ink tabular">
                  {formatDurationMs(bundle.proof.solveMs)}
                </div>
                {bundle.proof.computeMsSelfReported !== null && (
                  <div
                    title="Unverified local compute time supplied by the submitter; official ranking uses verifiable elapsed time since 00:00 UTC"
                    className="text-xs text-ink-muted tabular"
                  >
                    Self-reported compute: {formatDurationMs(bundle.proof.computeMsSelfReported)}
                  </div>
                )}
              </div>
              <div className="text-xs text-ink-muted tabular">
                Recorded {bundle.proof.verifiedAtUtc.replace("T", " ").replace(".000Z", " UTC")}
              </div>
            </div>

            {/* Independent local cryptographic verification states (specific & separate) */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-ink/12 text-xs">
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                <span className="inline-flex items-center gap-1.5 font-medium">
                  {checkingSig ? (
                    <>
                      <ShieldCheck className="h-4 w-4 text-ochre" />
                      <span className="text-ink-secondary">Verifying signature…</span>
                    </>
                  ) : sigAudit?.valid ? (
                    <span
                      title={`Verified locally via ${sigAudit.engineLabel} in ${sigAudit.checkMs}ms`}
                      className="inline-flex items-center gap-1.5 text-moss"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      <span>Signature verified</span>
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
                      <span className="text-ink-secondary">Verifying randomness…</span>
                    </>
                  ) : beaconAudit?.verified ? (
                    <span
                      title={`Verified locally via BLS12-381 in ${beaconAudit.verifyMs}ms`}
                      className="inline-flex items-center gap-1.5 text-moss"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      <span>Randomness verified</span>
                    </span>
                  ) : (
                    <>
                      <AlertCircle className="h-4 w-4 text-crimson" />
                      <span className="text-crimson">Randomness check unavailable</span>
                    </>
                  )}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-4">
                <button
                  type="button"
                  onClick={handleCopyShareText}
                  className="editorial-link py-1 text-ink-secondary cursor-pointer"
                >
                  {copiedKey === "share-text" ? "Copied summary" : "Copy share text"}
                </button>
                <a
                  href={proofBundleUrl(bundle.proof.id)}
                  download
                  className="inline-flex items-center gap-1 py-1 text-oxblood font-medium hover:underline"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Offline JSON bundle</span>
                </a>
              </div>
            </div>
          </section>

          {sharePreviewUrl && (
            <section className="space-y-2 animate-reveal">
              <div className="flex items-center justify-between text-xs text-ink-muted">
                <span>Generated 1200×630 share card preview</span>
                <a
                  href={sharePreviewUrl}
                  download={`ecdlp-proof-${bundle.proof.id}-${bundle.curve.id}-${bundle.proof.handle}.png`}
                  className="editorial-link text-oxblood"
                >
                  Download again
                </a>
              </div>
              <img
                src={sharePreviewUrl}
                alt={`Shareable verified proof card for ${bundle.proof.handle} solving ${pres.curveName}`}
                className="w-full rounded-[3px] border border-ink/15"
              />
            </section>
          )}

          {/* Full Cryptographic Evidence & Offline Verification Spec */}
          <section className="rounded-[3px] border border-ink/14 bg-paper-lift p-5 space-y-4 text-xs">
            <h2 className="text-sm font-semibold text-ink">
              Cryptographic proof &amp; independent verification
            </h2>

            <dl className="grid grid-cols-1 md:grid-cols-2 gap-4 font-mono text-[11.5px]">
              <div className="space-y-1">
                <dt className="font-sans text-xs text-ink-muted">
                  Signed payload (UTF-8)
                </dt>
                <dd className="text-oxblood [overflow-wrap:anywhere] select-all">
                  {bundle.proof.canonicalMessage}
                </dd>
              </div>

              <div className="space-y-1">
                <dt className="font-sans text-xs text-ink-muted">
                  Seed-to-key map &amp; RFC 9380 suite
                </dt>
                <dd className="text-ink [overflow-wrap:anywhere]">
                  {bundle.derivation?.version ?? H2C_DERIVATION_VERSION} · {h2c.suiteId} (L={h2c.L}B, Z={h2c.zSigned})
                </dd>
              </div>

              <div className="space-y-1 md:col-span-2">
                <dt className="flex items-center justify-between font-sans text-xs text-ink-muted">
                  <span>
                    Public key Q ({enc.standard} · {enc.formatFormula})
                  </span>
                  <button
                    type="button"
                    onClick={() => copy("q", bundle.curve.derivedPublicKey.compressedHex)}
                    className="inline-flex items-center gap-1 text-ink-secondary hover:text-oxblood cursor-pointer"
                  >
                    {copiedKey === "q" ? <Check className="h-3 w-3 text-moss" /> : <Copy className="h-3 w-3" />}
                    <span>{copiedKey === "q" ? "Copied" : "Copy Q"}</span>
                  </button>
                </dt>
                <dd className="text-ink [overflow-wrap:anywhere] select-all">
                  {bundle.curve.derivedPublicKey.compressedHex}
                </dd>
              </div>

              <div className="space-y-1 md:col-span-2">
                <dt className="flex items-center justify-between font-sans text-xs text-ink-muted">
                  <span>Canonical signature ({bundle.curve.sigScheme})</span>
                  <button
                    type="button"
                    onClick={() => copy("sig", bundle.proof.signatureHex)}
                    className="inline-flex items-center gap-1 text-ink-secondary hover:text-oxblood cursor-pointer"
                  >
                    {copiedKey === "sig" ? <Check className="h-3 w-3 text-moss" /> : <Copy className="h-3 w-3" />}
                    <span>{copiedKey === "sig" ? "Copied" : "Copy sig"}</span>
                  </button>
                </dt>
                <dd className="text-ink [overflow-wrap:anywhere] select-all">
                  {bundle.proof.signatureHex}
                </dd>
              </div>

              <div className="space-y-1 md:col-span-2">
                <dt className="flex flex-wrap items-baseline justify-between gap-2 font-sans text-xs text-ink-muted">
                  <span>Verify completely offline with ecdlp-solver CLI</span>
                  <a
                    href="https://github.com/grittygrease/ecdlp.live/releases/latest"
                    target="_blank"
                    rel="noreferrer"
                    className="editorial-link text-oxblood"
                  >
                    Download prebuilt binary ↗
                  </a>
                </dt>
                <dd className="rounded-[2px] border border-ink/12 bg-paper p-2.5 text-ink whitespace-pre-wrap break-all select-all">
                  {bundle.offlineVerifyCommands.verifyWithRustCli}
                </dd>
              </div>
            </dl>
          </section>
        </>
      ) : null}
    </main>
  );
}
