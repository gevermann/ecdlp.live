import { useEffect, useState } from "react";
import {
  ArrowUpRight,
  Check,
  CheckCircle2,
  Copy,
  KeyRound,
  Send,
  ShieldCheck,
  Terminal,
  AlertCircle,
  Zap,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { RhoCanvas } from "@/components/RhoCanvas";
import { cn, formatDurationMs, middleTruncate } from "@/lib/format";
import {
  checkSignatureInBrowser,
  derivePubkeyInBrowser,
  type BrowserCheckResult,
} from "@/lib/crypto";
import { submitProof, type CurveOverviewItem, type SubmitResponse } from "@/lib/api";
import { canonicalMessage, validateHandle, type CurveId } from "@worker/curves";
import type { DerivedPublicKey } from "@worker/crypto";

interface ChallengeBenchProps {
  curve: CurveOverviewItem;
  round: number;
  utcDate: string;
  randomnessHex: string;
  onSelectCurve: (curveId: CurveId) => void;
  onOpenCurveDetail?: (curveId: CurveId) => void;
  onSubmitted: (resp: SubmitResponse) => void;
}

export function ChallengeBench({
  curve,
  round,
  utcDate,
  randomnessHex,
  onSelectCurve,
  onOpenCurveDetail,
  onSubmitted,
}: ChallengeBenchProps) {
  const [handle, setHandle] = useState("anon_solver");
  const [signatureHex, setSignatureHex] = useState("");
  const [showFullKey, setShowFullKey] = useState(false);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [browserPubKey, setBrowserPubKey] = useState<DerivedPublicKey | null>(null);
  const [keyMatchVerified, setKeyMatchVerified] = useState<boolean | null>(null);

  const [checking, setChecking] = useState(false);
  const [checkResult, setCheckResult] = useState<BrowserCheckResult | null>(null);
  const [checkedFingerprint, setCheckedFingerprint] = useState<string | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitSuccess, setSubmitSuccess] = useState<SubmitResponse | null>(null);
  const [solveMeta, setSolveMeta] = useState<string | null>(null);
  const [computeMsInput, setComputeMsInput] = useState<string>("");

  const safeHandle = handle.trim();
  const handleValid = validateHandle(safeHandle);
  const messagePreview = canonicalMessage(
    curve.id,
    round,
    safeHandle || "<handle>"
  );

  // Independently re-derive public key in browser (Rust/WASM) and confirm parity with Worker!
  useEffect(() => {
    let active = true;
    setBrowserPubKey(null);
    setKeyMatchVerified(null);
    derivePubkeyInBrowser(curve.id, round, randomnessHex)
      .then((pk) => {
        if (!active) return;
        setBrowserPubKey(pk);
        setKeyMatchVerified(pk.compressedHex === curve.publicKey.compressedHex);
      })
      .catch(() => {
        if (active) setKeyMatchVerified(false);
      });
    return () => {
      active = false;
    };
  }, [curve.id, curve.publicKey.compressedHex, round, randomnessHex]);

  // Reset form verification whenever curve or round switches
  useEffect(() => {
    setSignatureHex("");
    setCheckResult(null);
    setCheckedFingerprint(null);
    setSubmitError(null);
    setSubmitSuccess(null);
    setSolveMeta(null);
    setComputeMsInput("");
  }, [curve.id, round]);

  const currentFingerprint = `${curve.id}|${round}|${safeHandle}|${signatureHex.trim().toLowerCase()}`;
  const isCheckFreshAndValid =
    checkResult?.valid === true && checkedFingerprint === currentFingerprint;

  const cleanedSigLenBytes = (() => {
    const clean = signatureHex.trim().replace(/^0x/i, "").replace(/\s+/g, "");
    return clean.length % 2 === 0 ? clean.length / 2 : -1;
  })();

  function copyValue(key: string, value: string) {
    navigator.clipboard.writeText(value).catch(() => {});
    setCopiedField(key);
    window.setTimeout(() => {
      setCopiedField((cur) => (cur === key ? null : cur));
    }, 1400);
  }

  async function handleCheck(sigOverride?: string, handleOverride?: string) {
    const h = (handleOverride ?? safeHandle).trim();
    const s = (sigOverride ?? signatureHex).trim();
    if (!validateHandle(h)) {
      setCheckResult(null);
      setSubmitError(
        "Handle must match Twitter/X rules: 1–15 ASCII letters, digits, or underscores ([A-Za-z0-9_])"
      );
      return;
    }
    if (!s) {
      setCheckResult(null);
      setSubmitError("Paste a hex signature before running Check");
      return;
    }
    setSubmitError(null);
    setSubmitSuccess(null);
    setChecking(true);
    try {
      const res = await checkSignatureInBrowser(
        curve.id,
        round,
        randomnessHex,
        h,
        s
      );
      setCheckResult(res);
      setCheckedFingerprint(`${curve.id}|${round}|${h}|${s.toLowerCase()}`);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Local verification error");
    } finally {
      setChecking(false);
    }
  }

  async function handleSubmit() {
    if (!isCheckFreshAndValid || !checkResult) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const parsedCompute = computeMsInput.trim()
        ? Math.max(0, Math.round(Number(computeMsInput.trim())))
        : null;
      const resp = await submitProof({
        curveId: curve.id,
        round,
        handle: safeHandle,
        signatureHex: checkResult.normalizedSignatureHex,
        clientMeta: solveMeta ?? `browser-webcrypto (${checkResult.engineLabel})`,
        computeMs:
          parsedCompute !== null && Number.isFinite(parsedCompute) ? parsedCompute : null,
      });
      setSubmitSuccess(resp);
      onSubmitted(resp);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Submission failed");
    } finally {
      setSubmitting(false);
    }
  }

  const pk = browserPubKey ?? curve.publicKey;
  const cliCommand = `cargo run --release -p ecdlp-solver -- solve --curve ${curve.id} --round ${round} --handle ${safeHandle || "your_handle"} --submit https://ecdlp.live`;

  return (
    <aside className="rounded-[4px] border border-[#232B27] bg-[#0D100F] p-4 sm:p-5 space-y-4">
      {/* Header */}
      <div className="flex items-start justify-between gap-3 border-b border-[#232B27] pb-3.5">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="font-mono text-lg font-semibold text-[#EEF2ED] tracking-[-0.02em]">
              {curve.displayName}
            </h2>
            <span className="rounded-[2px] border border-[#36423C] bg-[#141917] px-1.5 py-0.5 font-mono text-[11px] text-[#EEF2ED] tabular whitespace-nowrap shrink-0">
              {curve.bits}-bit
            </span>
            <span
              className={cn(
                "rounded-[2px] px-1.5 py-0.5 font-mono text-[11px] whitespace-nowrap shrink-0",
                curve.webcryptoNative
                  ? "border border-[#38BDF8]/35 bg-[#38BDF8]/10 text-[#38BDF8]"
                  : "border border-[#232B27] bg-[#070809] text-[#9CA9A0]"
              )}
            >
              {curve.webcryptoNative ? "WebCrypto Native" : "Rust / WASM"}
            </span>
          </div>
          <p className="mt-1 text-xs text-[#9CA9A0] flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
            <span>{curve.alias}</span>
            <span>·</span>
            <span>{curve.sigScheme}</span>
            <span>·</span>
            <span className="font-mono text-[11px] whitespace-nowrap tabular">
              Round #{round} ({utcDate})
            </span>
          </p>
        </div>

        <div className="flex flex-col items-end gap-1.5 shrink-0">
          {keyMatchVerified === true && (
            <span
              title="Public key independently re-derived in your browser from verified drand randomness"
              className="inline-flex items-center gap-1 rounded-[2px] border border-[#B8FF00]/35 bg-[#B8FF00]/10 px-2 py-0.5 font-mono text-[10px] text-[#B8FF00] whitespace-nowrap shrink-0"
            >
              <ShieldCheck className="h-3 w-3" />
              NUMS MATCH
            </span>
          )}
          {onOpenCurveDetail && (
            <a
              href={`/curve/${curve.id}`}
              onClick={(e) => {
                e.preventDefault();
                onOpenCurveDetail(curve.id);
              }}
              className="inline-flex items-center gap-1 font-mono text-[11px] text-[#9CA9A0] hover:text-[#B8FF00] whitespace-nowrap"
            >
              <span>Full curve page</span>
              <ArrowUpRight className="h-3 w-3" />
            </a>
          )}
        </div>
      </div>

      {/* Deterministic Public Key Well */}
      <div className="rounded-[4px] border border-[#232B27] bg-[#070809] p-3.5 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-medium text-[#EEF2ED] whitespace-nowrap">
            <KeyRound className="h-3.5 w-3.5 text-[#9CA9A0] shrink-0" />
            <span>Public Key Q</span>
            <span className="font-mono text-[11px] text-[#69776E] tabular">
              (ctr={pk.counter})
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setShowFullKey((v) => !v)}
              className="font-mono text-[11px] text-[#9CA9A0] hover:text-[#EEF2ED] cursor-pointer px-1"
            >
              {showFullKey ? "Compact" : "Expand"}
            </button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => copyValue("pk", pk.compressedHex)}
              aria-label="Copy compressed public key"
            >
              {copiedField === "pk" ? (
                <Check className="h-3 w-3 text-[#B8FF00]" />
              ) : (
                <Copy className="h-3 w-3" />
              )}
              <span>{copiedField === "pk" ? "Copied" : "Copy Q"}</span>
            </Button>
          </div>
        </div>

        <div className="font-mono text-xs text-[#EEF2ED] bg-[#0D100F] border border-[#1E2521] rounded-[2px] px-2.5 py-2 [overflow-wrap:anywhere]">
          {showFullKey ? pk.compressedHex : middleTruncate(pk.compressedHex, 20, 14)}
        </div>

        {showFullKey && pk.uncompressedHex && (
          <div className="space-y-1">
            <div className="font-mono text-[10px] text-[#69776E]">UNCOMPRESSED SEC1 (04 || X || Y)</div>
            <div className="font-mono text-[11px] text-[#9CA9A0] bg-[#0D100F] border border-[#1E2521] rounded-[2px] px-2.5 py-2 [overflow-wrap:anywhere]">
              {pk.uncompressedHex}
            </div>
          </div>
        )}

        {pk.x25519UHex && (
          <div className="space-y-1 pt-1 border-t border-[#1D2420]">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[10px] text-[#9CA9A0]">
                BIRATIONAL X25519 MONTGOMERY U-COORD
              </span>
              <button
                type="button"
                onClick={() => copyValue("x25519", pk.x25519UHex!)}
                className="font-mono text-[10px] text-[#B8FF00] hover:underline cursor-pointer"
              >
                {copiedField === "x25519" ? "Copied" : "Copy u"}
              </button>
            </div>
            <div className="font-mono text-[11px] text-[#9CA9A0] bg-[#0D100F] border border-[#1E2521] rounded-[2px] px-2.5 py-1.5 [overflow-wrap:anywhere]">
              {showFullKey ? pk.x25519UHex : middleTruncate(pk.x25519UHex, 18, 12)}
            </div>
          </div>
        )}

        <p className="text-[11px] text-[#69776E]">
          Derived deterministically via SHA-512 try-and-increment from drand quicknet round #{round}. No private scalar was generated.
        </p>
      </div>

      {/* Curve-specific action module */}
      {curve.id === "ecdlp-36" ? (
        <RhoCanvas
          curveId="ecdlp-36"
          round={round}
          randomnessHex={randomnessHex}
          handle={safeHandle || "browser_anon"}
          onSolved={({ signatureHex: sig, ops, elapsedMs, opsPerSec }) => {
            const h = safeHandle || "browser_anon";
            if (!safeHandle) setHandle(h);
            setSignatureHex(sig);
            setComputeMsInput(String(Math.max(1, Math.round(elapsedMs))));
            setSolveMeta(
              `browser-wasm-rho (${ops.toLocaleString("en-US")} ops, ${formatDurationMs(elapsedMs)}, ${Math.round(opsPerSec / 1000)}k/s)`
            );
            void handleCheck(sig, h);
          }}
        />
      ) : curve.id === "ecdlp-52" || curve.id === "ecdlp-64" ? (
        <div className="rounded-[4px] border border-[#232B27] bg-[#070809] p-3.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-medium text-[#EEF2ED]">
              <Terminal className="h-3.5 w-3.5 text-[#F5A623] shrink-0" />
              <span>Run Rust Pollard&apos;s Rho CLI</span>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => copyValue("cli", cliCommand)}
            >
              {copiedField === "cli" ? (
                <Check className="h-3 w-3 text-[#B8FF00]" />
              ) : (
                <Copy className="h-3 w-3" />
              )}
              <span>{copiedField === "cli" ? "Copied" : "Copy cmd"}</span>
            </Button>
          </div>
          <pre className="overflow-x-auto rounded-[2px] border border-[#1E2521] bg-[#0D100F] p-2.5 font-mono text-[11px] text-[#9CA9A0] leading-relaxed">
            <code>{cliCommand}</code>
          </pre>
        </div>
      ) : (
        <div className="rounded-[4px] border border-[#232B27] bg-[#070809] p-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-xs font-medium text-[#EEF2ED]">
              Expected Pollard&apos;s rho work: <span className="font-mono">{curve.expectedRhoOps}</span>
            </div>
            <div className="text-[11px] text-[#9CA9A0] mt-0.5">
              Want to test the full Check → Submit flow right now?
            </div>
          </div>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => onSelectCurve("ecdlp-36")}
          >
            <Zap className="h-3.5 w-3.5 text-[#B8FF00]" />
            <span>Try 36-bit in browser</span>
          </Button>
        </div>
      )}

      {/* Check -> Submit Proof Bench */}
      <div className="border-t border-[#232B27] pt-4 space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-sm font-semibold text-[#EEF2ED]">
            Verify &amp; Submit Proof
          </h3>
          <span className="font-mono text-[11px] text-[#69776E] whitespace-nowrap">
            Check local → Submit to D1
          </span>
        </div>

        {/* Handle field */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <label htmlFor="ecdlp-handle" className="text-xs font-medium text-[#9CA9A0]">
              Competitor handle (Twitter/X format, no @)
            </label>
            <span className="font-mono text-[11px] text-[#69776E] tabular">
              {safeHandle.length}/15
            </span>
          </div>
          <input
            id="ecdlp-handle"
            type="text"
            maxLength={15}
            pattern="[A-Za-z0-9_]{1,15}"
            value={handle}
            onChange={(e) => setHandle(e.target.value)}
            placeholder="satoshi"
            autoComplete="off"
            spellCheck={false}
            className="w-full h-9 rounded-[4px] border border-[#232B27] bg-[#070809] px-3 font-mono text-sm text-[#EEF2ED] placeholder:text-[#4F5B53] focus:border-[#B8FF00] outline-none"
          />
          {!handleValid && handle.length > 0 && (
            <p className="text-[11px] text-[#FF6B6B]">
              Twitter/X handle rules only: 1–15 ASCII letters, digits, or underscores ([A-Za-z0-9_]).
            </p>
          )}
        </div>

        {/* Canonical message preview */}
        <div className="space-y-1">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-[#9CA9A0]">Canonical signed payload (UTF-8)</span>
            <button
              type="button"
              onClick={() => copyValue("msg", messagePreview)}
              className="font-mono text-[11px] text-[#9CA9A0] hover:text-[#EEF2ED] cursor-pointer"
            >
              {copiedField === "msg" ? "Copied" : "Copy payload"}
            </button>
          </div>
          <div className="rounded-[2px] border border-[#1E2521] bg-[#070809] px-2.5 py-1.5 font-mono text-xs text-[#B8FF00] [overflow-wrap:anywhere]">
            {messagePreview}
          </div>
        </div>

        {/* Signature hex input */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="ecdlp-sig" className="text-xs font-medium text-[#9CA9A0]">
              Signature hex ({curve.sigBytes}B raw r||s
              {curve.id === "p192" ||
              curve.id === "secp256k1" ||
              curve.id === "p256" ||
              curve.id === "p384"
                ? " or DER"
                : ""}
              )
            </label>
            <span className="font-mono text-[11px] text-[#69776E] tabular">
              {cleanedSigLenBytes > 0
                ? `${cleanedSigLenBytes}B`
                : cleanedSigLenBytes === -1
                  ? "odd hex"
                  : `expect ${curve.sigBytes}B`}
            </span>
          </div>
          <textarea
            id="ecdlp-sig"
            rows={3}
            value={signatureHex}
            onChange={(e) => setSignatureHex(e.target.value)}
            placeholder={`Paste ${curve.sigBytes * 2}-char hex signature over canonical payload…`}
            spellCheck={false}
            className="w-full rounded-[4px] border border-[#232B27] bg-[#070809] p-2.5 font-mono text-xs text-[#EEF2ED] placeholder:text-[#4F5B53] focus:border-[#B8FF00] outline-none resize-y [overflow-wrap:anywhere]"
          />
        </div>

        {/* Optional self-reported compute time */}
        <div className="flex items-center justify-between gap-2.5">
          <label
            htmlFor="ecdlp-compute-ms"
            className="text-xs text-[#9CA9A0] shrink-0"
            title="Optional local solver duration; displayed separately from authoritative UTC elapsed time"
          >
            Compute time <span className="text-[#69776E]">(ms · self-reported)</span>
          </label>
          <input
            id="ecdlp-compute-ms"
            type="number"
            min={0}
            step={1}
            value={computeMsInput}
            onChange={(e) => setComputeMsInput(e.target.value)}
            placeholder="optional"
            className="h-8 w-32 rounded-[4px] border border-[#232B27] bg-[#070809] px-2.5 font-mono text-xs text-[#EEF2ED] placeholder:text-[#4F5B53] focus:border-[#B8FF00] outline-none tabular text-right"
          />
        </div>

        {/* Two-step Check -> Submit action bar */}
        <div className="grid grid-cols-2 gap-2.5 pt-1">
          <Button
            variant="secondary"
            size="lg"
            disabled={checking || !handleValid || signatureHex.trim().length === 0}
            onClick={() => void handleCheck()}
          >
            <ShieldCheck className="h-4 w-4" />
            <span>{checking ? "Checking…" : "Check signature"}</span>
          </Button>

          <Button
            variant="primary"
            size="lg"
            disabled={!isCheckFreshAndValid || submitting}
            onClick={() => void handleSubmit()}
          >
            <Send className="h-4 w-4" />
            <span>{submitting ? "Submitting…" : "Submit proof"}</span>
          </Button>
        </div>

        {/* Local Check feedback */}
        {checkResult && checkedFingerprint === currentFingerprint && (
          <div
            className={cn(
              "animate-reveal rounded-[4px] border px-3 py-2.5 text-xs flex items-start gap-2",
              checkResult.valid
                ? "border-[#B8FF00]/45 bg-[#B8FF00]/10 text-[#EEF2ED]"
                : "border-[#FF3B3B]/45 bg-[#FF3B3B]/10 text-[#FF8A8A]"
            )}
          >
            {checkResult.valid ? (
              <CheckCircle2 className="h-4 w-4 text-[#B8FF00] shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="h-4 w-4 text-[#FF3B3B] shrink-0 mt-0.5" />
            )}
            <div className="min-w-0">
              <div className="font-medium">
                {checkResult.valid
                  ? `Valid signature — verified in browser via ${checkResult.engineLabel} (${checkResult.checkMs}ms)`
                  : `Invalid signature (${checkResult.engineLabel})`}
              </div>
              {checkResult.error && (
                <div className="mt-0.5 font-mono text-[11px] opacity-90">
                  {checkResult.error}
                </div>
              )}
              {checkResult.valid && !submitSuccess && (
                <div className="mt-0.5 text-[#9CA9A0]">
                  Click <strong className="text-[#EEF2ED]">Submit proof</strong> to verify server-side and record on the leaderboard.
                </div>
              )}
            </div>
          </div>
        )}

        {/* Server Submission confirmation */}
        {submitSuccess && (
          <div className="animate-reveal rounded-[4px] border border-[#B8FF00] bg-[#B8FF00]/12 px-3 py-2.5 text-xs space-y-1">
            <div className="flex items-center gap-2 font-semibold text-[#B8FF00]">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>
                Recorded on leaderboard · Daily Rank #{submitSuccess.dailyRank}
              </span>
            </div>
            <div className="font-mono text-[11px] text-[#EEF2ED] tabular">
              Elapsed from drand release: {formatDurationMs(submitSuccess.submission.solveMs)}
              {submitSuccess.isFirstBlood ? " · FIRST BLOOD" : ""}
              {submitSuccess.isAllTimeRecord ? " · NEW ALL-TIME RECORD" : ""}
            </div>
          </div>
        )}

        {submitError && (
          <div className="rounded-[4px] border border-[#FF3B3B]/45 bg-[#FF3B3B]/10 px-3 py-2 text-xs text-[#FF8A8A] flex items-start gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-[#FF3B3B]" />
            <span className="min-w-0 [overflow-wrap:anywhere]">{submitError}</span>
          </div>
        )}
      </div>
    </aside>
  );
}
