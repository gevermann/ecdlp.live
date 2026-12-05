import { useEffect, useState } from "react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  Send,
  ShieldCheck,
  Terminal,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { RhoCanvas, type RhoSolvedPayload } from "@/components/RhoCanvas";
import { cn, formatDurationMs } from "@/lib/format";
import {
  checkSignatureInBrowser,
  derivePubkeyInBrowser,
  signWithScalarInBrowser,
  type BrowserCheckResult,
} from "@/lib/crypto";
import { submitProof, type CurveOverviewItem, type SubmitResponse } from "@/lib/api";
import { yearsToCrackBitcoinAtRate } from "@/lib/humanCopy";
import { canonicalMessage, validateHandle } from "@worker/curves";
import type { DerivedPublicKey } from "@worker/crypto";

interface ChallengeBenchProps {
  curve: CurveOverviewItem;
  round: number;
  utcDate: string;
  todayDate: string;
  beaconTimeSec: number;
  randomnessHex: string;
  onSubmitted: (resp: SubmitResponse) => void;
}

function formatReadableUtcDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  if (!y || !m || !d) return iso;
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

export function ChallengeBench({
  curve,
  round,
  utcDate,
  todayDate,
  beaconTimeSec,
  randomnessHex,
  onSubmitted,
}: ChallengeBenchProps) {
  const [handle, setHandle] = useState("anon_solver");
  const [signatureHex, setSignatureHex] = useState("");
  const [derivationOpen, setDerivationOpen] = useState(false);
  const [submitDrawerOpen, setSubmitDrawerOpen] = useState(false);
  const [cliPanelOpen, setCliPanelOpen] = useState(curve.id !== "ecdlp-36");
  const [sourceBuildOpen, setSourceBuildOpen] = useState(false);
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
  const [rhoSolved, setRhoSolved] = useState<RhoSolvedPayload | null>(null);

  const safeHandle = handle.trim();
  const handleValid = validateHandle(safeHandle);
  const isHistorical = utcDate < todayDate;
  const estElapsedMs = Math.max(0, Date.now() - beaconTimeSec * 1000);
  const messagePreview = canonicalMessage(
    curve.id,
    round,
    safeHandle || "<handle>"
  );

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

  useEffect(() => {
    setSignatureHex("");
    setCheckResult(null);
    setCheckedFingerprint(null);
    setSubmitError(null);
    setSubmitSuccess(null);
    setSolveMeta(null);
    setComputeMsInput("");
    setRhoSolved(null);
    setDerivationOpen(false);
    setSubmitDrawerOpen(false);
    setCliPanelOpen(curve.id !== "ecdlp-36");
    setSourceBuildOpen(false);
  }, [curve.id, round]);

  // If the visitor cracked this round in browser and edits their handle,
  // smoothly re-sign with their locally recovered scalar so they never have to re-solve.
  useEffect(() => {
    if (!rhoSolved || !handleValid) return;
    let active = true;
    signWithScalarInBrowser(curve.id, round, safeHandle, rhoSolved.scalarHex)
      .then((sig) => {
        if (!active) return;
        setSignatureHex(sig);
        void handleCheck(sig, safeHandle);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [safeHandle, handleValid, rhoSolved?.scalarHex]);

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
        "Handle must match Twitter/X rules: 1–15 ASCII letters, digits, or underscores ([A-Za-z0-9_])."
      );
      return;
    }
    if (!s) {
      setCheckResult(null);
      setSubmitError("Paste a hex signature before running Check.");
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
        clientMeta: solveMeta ?? `browser (${checkResult.engineLabel})`,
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

  function copyShareCard() {
    if (!rhoSolved) return;
    const text = [
      `ecdlp.live · ${utcDate} (${curve.displayName})`,
      `Cracked in ${formatDurationMs(rhoSolved.elapsedMs)} (${rhoSolved.ops.toLocaleString("en-US")} steps in browser).`,
      `At this speed, Bitcoin's 256-bit curve would take ~${yearsToCrackBitcoinAtRate(rhoSolved.opsPerSec)} years.`,
    ].join("\n");
    copyValue("share", text);
  }

  const pk = browserPubKey ?? curve.publicKey;
  const repoGitUrl = "https://github.com/grittygrease/ecdlp.live.git";
  const solverSourceUrl =
    "https://github.com/grittygrease/ecdlp.live/tree/main/crates/ecdlp-solver";
  const rustupCommand =
    "curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh";
  const installCliCommand = `cargo install --git ${repoGitUrl} --locked ecdlp-solver`;
  const effectiveHandle = safeHandle || "your_handle";
  const solveCliCommand = `ecdlp-solver solve --curve ${curve.id} --round ${round} --handle ${effectiveHandle} --submit https://ecdlp.live`;
  const buildFromSourceCommand = `git clone ${repoGitUrl} && cd ecdlp.live\ncargo run --release -p ecdlp-solver -- solve --curve ${curve.id} --round ${round} --handle ${effectiveHandle} --submit https://ecdlp.live`;
  const isBrowserRhoCurve = curve.id === "ecdlp-36" || curve.id === "ecdlp-52";
  const isNativeCliCurve =
    curve.id === "ecdlp-36" || curve.id === "ecdlp-52" || curve.id === "ecdlp-64";
  const cliSpeedNote =
    curve.id === "ecdlp-36"
      ? "~2ms on 8-core CPU"
      : curve.id === "ecdlp-52"
        ? "~0.5s on 8-core CPU"
        : "~31s on 8-core CPU";

  return (
    <div className="space-y-7">
      {/* BAND 3 — HERO ARTIFACT: Full-Width Untruncated Daily Public Key Q */}
      <section
        aria-labelledby="daily-pubkey-heading"
        className="border-y border-[#1B1414]/15 bg-[#FAF7F1] px-5 py-6 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
            <h2
              id="daily-pubkey-heading"
              className="text-xs font-medium uppercase tracking-[0.05em] text-[#1B1414]"
            >
              {isHistorical
                ? `Challenge public key Q · ${formatReadableUtcDate(utcDate)}`
                : `Today's challenge public key Q`}
            </h2>
            <span className="font-mono text-xs text-[#84736D] tabular">
              {!isHistorical && `${formatReadableUtcDate(utcDate)} · `}
              round #{round.toLocaleString("en-US")}
            </span>
            {keyMatchVerified === true && (
              <span
                title="Independently re-derived in your browser from verified drand randomness"
                className="inline-flex items-center gap-1 font-mono text-[11px] text-[#27543E]"
              >
                <CheckCircle2 className="h-3 w-3" />
                <span>NUMS verified</span>
              </span>
            )}
          </div>

          <Button
            variant="outline"
            size="sm"
            onClick={() => copyValue("pk", pk.compressedHex)}
          >
            {copiedField === "pk" ? (
              <>
                <Check className="h-3.5 w-3.5 text-[#27543E]" />
                <span className="text-[#27543E]">Copied Q</span>
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" />
                <span>Copy Q</span>
              </>
            )}
          </Button>
        </div>

        {/* Full untruncated compressed public key — unmistakable focal artifact */}
        <div
          data-testid="daily-public-key"
          className="font-mono text-[14px] sm:text-[15.5px] leading-[1.65] font-medium text-[#1B1414] [overflow-wrap:anywhere] select-all"
        >
          {pk.compressedHex}
        </div>

        {/* Ed25519 birational X25519 Montgomery u-coordinate */}
        {pk.x25519UHex && (
          <div className="pt-3 border-t border-[#1B1414]/10 space-y-1">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-mono text-[11px] uppercase tracking-[0.04em] text-[#84736D]">
                Birational X25519 Montgomery u
              </span>
              <button
                type="button"
                onClick={() => copyValue("x25519", pk.x25519UHex!)}
                className="editorial-link text-xs text-[#6D2222] cursor-pointer"
              >
                {copiedField === "x25519" ? "Copied u" : "Copy u"}
              </button>
            </div>
            <div className="font-mono text-[13px] text-[#5E504C] [overflow-wrap:anywhere] select-all">
              {pk.x25519UHex}
            </div>
          </div>
        )}

        {/* Historical day open-submission whisper */}
        {isHistorical && (
          <p className="text-xs text-[#6D2222] pt-1">
            Historical challenge ({utcDate}) — still open for submissions (current elapsed{" "}
            <span className="font-mono tabular">{formatDurationMs(estElapsedMs)}</span>).
          </p>
        )}

        {/* Provenance footer + progressive disclosure for SEC1 / counter / seed */}
        <div className="pt-3 border-t border-[#1B1414]/8 flex flex-wrap items-center justify-between gap-2 text-xs text-[#84736D]">
          <span>
            Derived via SHA-512 hash-to-curve from {utcDate} drand randomness · no private key exists.
          </span>
          <button
            type="button"
            onClick={() => setDerivationOpen((v) => !v)}
            aria-expanded={derivationOpen}
            className="inline-flex items-center gap-1 text-[#5E504C] hover:text-[#6D2222] transition-colors cursor-pointer whitespace-nowrap"
          >
            <span className="editorial-link">SEC1 &amp; derivation</span>
            {derivationOpen ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </button>
        </div>

        {derivationOpen && (
          <div className="animate-reveal pt-3 border-t border-[#1B1414]/10 space-y-2.5 text-xs font-mono">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="text-[#84736D]">h2c counter:</span>
              <span className="text-[#1B1414] tabular">ctr = {pk.counter}</span>
            </div>
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px] text-[#84736D]">
                <span>drand quicknet randomness (32B)</span>
                <button
                  type="button"
                  onClick={() => copyValue("rand", randomnessHex)}
                  className="editorial-link text-[#5E504C] cursor-pointer"
                >
                  {copiedField === "rand" ? "Copied" : "Copy"}
                </button>
              </div>
              <div className="text-[11.5px] text-[#5E504C] [overflow-wrap:anywhere] select-all">
                {randomnessHex}
              </div>
            </div>
            {pk.uncompressedHex && (
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px] text-[#84736D]">
                  <span>Uncompressed SEC1 (04 || X || Y)</span>
                  <button
                    type="button"
                    onClick={() => copyValue("sec1", pk.uncompressedHex!)}
                    className="editorial-link text-[#5E504C] cursor-pointer"
                  >
                    {copiedField === "sec1" ? "Copied" : "Copy"}
                  </button>
                </div>
                <div className="text-[11.5px] text-[#5E504C] [overflow-wrap:anywhere] select-all">
                  {pk.uncompressedHex}
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* BAND 4 — TIER-ADAPTIVE ACTION SURFACE */}

      {/* Tier 1: Browser-solvable curves (ECDLP-36 & ECDLP-52) */}
      {(curve.id === "ecdlp-36" || curve.id === "ecdlp-52") && (
        <section className="space-y-4 border-b border-[#1B1414]/12 pb-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-xs font-medium uppercase tracking-[0.05em] text-[#5E504C]">
                Solve in your browser
              </h3>
              <p className="text-xs text-[#84736D] mt-0.5">
                {curve.id === "ecdlp-36"
                  ? "Runs Rust/WASM Pollard's rho locally (< 1s) and signs your handle automatically."
                  : "Runs Rust/WASM Pollard's rho locally (~1–2m), or install the native Rust CLI below (~0.5s)."}
              </p>
            </div>

            <label className="inline-flex items-center gap-2 text-xs text-[#5E504C]">
              <span>Handle</span>
              <input
                type="text"
                maxLength={15}
                pattern="[A-Za-z0-9_]{1,15}"
                value={handle}
                onChange={(e) => setHandle(e.target.value)}
                placeholder="your_handle"
                spellCheck={false}
                className="h-8 w-40 rounded-[3px] border border-[#1B1414]/20 bg-[#FAF7F1] px-2.5 font-mono text-xs text-[#1B1414] focus:border-[#6D2222] outline-none"
              />
            </label>
          </div>

          <RhoCanvas
            curveId={curve.id}
            round={round}
            randomnessHex={randomnessHex}
            handle={safeHandle || "anon_solver"}
            onSolved={(payload) => {
              const h = safeHandle || "anon_solver";
              if (!safeHandle) setHandle(h);
              setRhoSolved(payload);
              setSignatureHex(payload.signatureHex);
              setComputeMsInput(String(Math.max(1, Math.round(payload.elapsedMs))));
              setSolveMeta(
                `browser-wasm-rho (${payload.ops.toLocaleString("en-US")} ops, ${formatDurationMs(payload.elapsedMs)}, ${Math.round(payload.opsPerSec / 1000)}k/s)`
              );
              void handleCheck(payload.signatureHex, h);
            }}
          />

          {/* 1-Click Auto-Filled Claim Strip when solved */}
          {rhoSolved && (
            <div className="animate-reveal flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-y border-[#27543E]/30 bg-[#27543E]/6 px-4 py-3 text-xs">
              <div className="space-y-0.5 text-[#5E504C]">
                <div className="text-[#1B1414] font-medium">
                  Unlocked in{" "}
                  <span className="font-mono text-[#27543E]">
                    {formatDurationMs(rhoSolved.elapsedMs)}
                  </span>{" "}
                  · RFC 6979 signature verified locally
                </div>
                <div>
                  At this speed, a 256-bit curve takes ~
                  <span className="font-mono text-[#1B1414]">
                    {yearsToCrackBitcoinAtRate(rhoSolved.opsPerSec)}
                  </span>{" "}
                  years ·{" "}
                  <button
                    type="button"
                    onClick={copyShareCard}
                    className="editorial-link text-[#6D2222] cursor-pointer"
                  >
                    {copiedField === "share" ? "Copied receipt" : "Copy share card"}
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-2.5 shrink-0">
                <Button
                  variant="primary"
                  size="sm"
                  disabled={!isCheckFreshAndValid || submitting}
                  onClick={() => void handleSubmit()}
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>
                    {submitting
                      ? "Submitting…"
                      : `Submit as ${safeHandle || "anon_solver"}`}
                  </span>
                </Button>
              </div>
            </div>
          )}

          {submitSuccess && (
            <div className="animate-reveal border-y border-[#27543E]/35 bg-[#27543E]/8 px-4 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium text-[#27543E]">
                Recorded — Daily Rank #{submitSuccess.dailyRank}
                {submitSuccess.isFirstBlood ? " · First Blood" : ""}
              </span>
              <span className="font-mono text-[#1B1414] tabular">
                Elapsed from {utcDate} 00:00 UTC: {formatDurationMs(submitSuccess.submission.solveMs)}
              </span>
            </div>
          )}

          {submitError && !submitDrawerOpen && (
            <p className="text-xs text-[#A61C1C]">{submitError}</p>
          )}
        </section>
      )}

      {/* Native Multi-Core Rust Pollard's Rho CLI (ECDLP-36 / ECDLP-52 / ECDLP-64) */}
      {isNativeCliCurve && (
        <section
          data-testid="rust-cli-panel"
          className="space-y-4 border-b border-[#1B1414]/12 pb-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <Terminal className="h-3.5 w-3.5 text-[#6D2222]" />
                <h3 className="text-xs font-medium uppercase tracking-[0.05em] text-[#1B1414]">
                  Run native Rust Pollard&apos;s rho solver
                </h3>
                <span className="font-mono text-[11px] text-[#84736D]">
                  ({cliSpeedNote})
                </span>
              </div>
              <p className="text-xs text-[#5E504C]">
                Multi-core Montgomery-batched CLI that fetches drand, solves{" "}
                <span className="font-mono text-[#1B1414]">{curve.displayName}</span>, signs
                RFC 6979, and submits automatically.
              </p>
            </div>

            <div className="flex items-center gap-3">
              {!isBrowserRhoCurve && (
                <label className="inline-flex items-center gap-2 text-xs text-[#5E504C]">
                  <span>Handle</span>
                  <input
                    type="text"
                    maxLength={15}
                    pattern="[A-Za-z0-9_]{1,15}"
                    value={handle}
                    onChange={(e) => setHandle(e.target.value)}
                    placeholder="your_handle"
                    spellCheck={false}
                    className="h-8 w-36 rounded-[3px] border border-[#1B1414]/20 bg-[#FAF7F1] px-2.5 font-mono text-xs text-[#1B1414] focus:border-[#6D2222] outline-none"
                  />
                </label>
              )}
              {curve.id === "ecdlp-36" && (
                <Button
                  variant="outline"
                  size="sm"
                  aria-expanded={cliPanelOpen}
                  onClick={() => setCliPanelOpen((v) => !v)}
                >
                  <span>{cliPanelOpen ? "Hide CLI setup" : "Install & run CLI"}</span>
                  {cliPanelOpen ? (
                    <ChevronUp className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5" />
                  )}
                </Button>
              )}
            </div>
          </div>

          {cliPanelOpen && (
            <div className="animate-reveal space-y-3.5 rounded-[3px] border border-[#1B1414]/15 bg-[#FAF7F1] p-4">
              {/* Step 1: Rust toolchain prerequisite */}
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
                  <span className="text-[#1B1414] font-medium">
                    <span className="font-mono text-[#6D2222] mr-1.5">1.</span>
                    Install Rust toolchain{" "}
                    <span className="font-normal text-[#84736D]">
                      (skip if <code className="font-mono text-[#5E504C]">cargo</code> is already installed)
                    </span>
                  </span>
                  <div className="flex items-center gap-3 text-[11px]">
                    <a
                      href="https://rustup.rs"
                      target="_blank"
                      rel="noreferrer"
                      className="editorial-link inline-flex items-center gap-1 text-[#5E504C] hover:text-[#6D2222]"
                    >
                      <span>rustup.rs (macOS / Linux / Windows)</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                    <button
                      type="button"
                      onClick={() => copyValue("rustup", rustupCommand)}
                      className="editorial-link text-[#6D2222] cursor-pointer"
                    >
                      {copiedField === "rustup" ? "Copied" : "Copy"}
                    </button>
                  </div>
                </div>
                <pre className="overflow-x-auto rounded-[2px] border border-[#1B1414]/10 bg-[#F4EFE6] px-3 py-2 font-mono text-[11.5px] text-[#1B1414] select-all">
                  <code>{rustupCommand}</code>
                </pre>
                <p className="text-[11px] text-[#84736D]">
                  Open a new terminal (or run{" "}
                  <code className="font-mono text-[#5E504C]">source &quot;$HOME/.cargo/env&quot;</code>) after
                  installing Rust so <code className="font-mono text-[#5E504C]">cargo</code> is on your{" "}
                  <code className="font-mono text-[#5E504C]">PATH</code>.
                </p>
              </div>

              {/* Step 2: One-time cargo install from GitHub */}
              <div className="space-y-1.5 pt-2.5 border-t border-[#1B1414]/10">
                <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
                  <span className="text-[#1B1414] font-medium">
                    <span className="font-mono text-[#6D2222] mr-1.5">2.</span>
                    Install <code className="font-mono">ecdlp-solver</code> once{" "}
                    <span className="font-normal text-[#84736D]">(compiles from GitHub, ~1 min)</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => copyValue("install-cli", installCliCommand)}
                    className="editorial-link text-[11px] text-[#6D2222] cursor-pointer"
                  >
                    {copiedField === "install-cli" ? "Copied" : "Copy"}
                  </button>
                </div>
                <pre className="overflow-x-auto rounded-[2px] border border-[#1B1414]/10 bg-[#F4EFE6] px-3 py-2 font-mono text-[11.5px] text-[#1B1414] select-all">
                  <code>{installCliCommand}</code>
                </pre>
              </div>

              {/* Step 3: Solve & submit this round */}
              <div className="space-y-1.5 pt-2.5 border-t border-[#1B1414]/10">
                <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
                  <span className="text-[#1B1414] font-medium">
                    <span className="font-mono text-[#6D2222] mr-1.5">3.</span>
                    Solve &amp; submit round{" "}
                    <span className="font-mono tabular">#{round.toLocaleString("en-US")}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => copyValue("solve-cli", solveCliCommand)}
                    className="editorial-link text-[11px] text-[#6D2222] cursor-pointer"
                  >
                    {copiedField === "solve-cli" ? "Copied" : "Copy"}
                  </button>
                </div>
                <pre className="overflow-x-auto rounded-[2px] border border-[#1B1414]/10 bg-[#F4EFE6] px-3 py-2 font-mono text-[11.5px] text-[#1B1414] select-all">
                  <code>{solveCliCommand}</code>
                </pre>
                <p className="text-[11px] text-[#84736D]">
                  Replace <code className="font-mono text-[#5E504C]">--handle</code> with your handle (or edit the Handle field above). Omit{" "}
                  <code className="font-mono text-[#5E504C]">--submit https://ecdlp.live</code> to dry-run locally without posting.
                </p>
              </div>

              {/* Alternative: clone & build from source + GitHub source link */}
              <div className="pt-2.5 border-t border-[#1B1414]/10 flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-[#5E504C]">
                <button
                  type="button"
                  onClick={() => setSourceBuildOpen((v) => !v)}
                  aria-expanded={sourceBuildOpen}
                  className="inline-flex items-center gap-1 hover:text-[#6D2222] transition-colors cursor-pointer"
                >
                  <span className="editorial-link">Or clone &amp; build from source</span>
                  {sourceBuildOpen ? (
                    <ChevronUp className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5" />
                  )}
                </button>

                <a
                  href={solverSourceUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="editorial-link inline-flex items-center gap-1 text-[#5E504C] hover:text-[#6D2222]"
                >
                  <span>Inspect crates/ecdlp-solver on GitHub</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>

              {sourceBuildOpen && (
                <div className="animate-reveal space-y-1.5 pt-1">
                  <div className="flex items-center justify-between text-[11px] text-[#84736D]">
                    <span>Clone repository and run release build</span>
                    <button
                      type="button"
                      onClick={() => copyValue("source-cli", buildFromSourceCommand)}
                      className="editorial-link text-[#6D2222] cursor-pointer"
                    >
                      {copiedField === "source-cli" ? "Copied" : "Copy"}
                    </button>
                  </div>
                  <pre className="overflow-x-auto rounded-[2px] border border-[#1B1414]/10 bg-[#F4EFE6] px-3 py-2 font-mono text-[11.5px] text-[#1B1414] select-all">
                    <code>{buildFromSourceCommand}</code>
                  </pre>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* Collapsible Manual Verification & Proof Submission Bar (Clean on ALL curves!) */}
      <section className="border-b border-[#1B1414]/12 pb-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-[#5E504C]">
            {isBrowserRhoCurve
              ? "Solved externally or want to inspect the signed payload?"
              : "Recovered the private scalar d? Signatures are checked locally in your browser before submission."}
          </p>
          <Button
            variant={submitDrawerOpen ? "secondary" : "outline"}
            size="sm"
            aria-expanded={submitDrawerOpen}
            onClick={() => setSubmitDrawerOpen((v) => !v)}
          >
            <span>
              {submitDrawerOpen
                ? "Hide submission form"
                : isBrowserRhoCurve
                  ? "Manual check & submit"
                  : "Have a valid signature? Submit proof"}
            </span>
            {submitDrawerOpen ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </Button>
        </div>

        {submitDrawerOpen && (
          <div className="animate-reveal pt-3 border-t border-[#1B1414]/10 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_180px] gap-4">
              <div className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <label htmlFor="ecdlp-handle" className="text-[#5E504C]">
                    Handle (Twitter/X rules, no @)
                  </label>
                  <span className="font-mono text-[11px] text-[#84736D] tabular">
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
                  className="w-full h-9 rounded-[3px] border border-[#1B1414]/20 bg-[#FAF7F1] px-3 font-mono text-sm text-[#1B1414] placeholder:text-[#84736D] focus:border-[#6D2222] outline-none"
                />
                {!handleValid && handle.length > 0 && (
                  <p className="text-xs text-[#A61C1C]">
                    1–15 ASCII letters, digits, or underscores only ([A-Za-z0-9_]).
                  </p>
                )}
              </div>

              <div className="space-y-1">
                <label htmlFor="ecdlp-compute-ms" className="block text-xs text-[#5E504C]">
                  Compute time <span className="text-[#84736D]">(ms, optional)</span>
                </label>
                <input
                  id="ecdlp-compute-ms"
                  type="number"
                  min={0}
                  step={1}
                  value={computeMsInput}
                  onChange={(e) => setComputeMsInput(e.target.value)}
                  placeholder="optional"
                  className="w-full h-9 rounded-[3px] border border-[#1B1414]/20 bg-[#FAF7F1] px-3 font-mono text-sm text-[#1B1414] placeholder:text-[#84736D] focus:border-[#6D2222] outline-none tabular"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 bg-[#FAF7F1] border-y border-[#1B1414]/10 px-3 py-2 text-xs">
              <div className="min-w-0 flex-1">
                <span className="text-[#84736D] mr-2">Sign UTF-8 payload:</span>
                <span className="font-mono text-[#6D2222] [overflow-wrap:anywhere] select-all">
                  {messagePreview}
                </span>
              </div>
              <button
                type="button"
                onClick={() => copyValue("msg", messagePreview)}
                className="editorial-link text-[11px] text-[#5E504C] shrink-0 cursor-pointer"
              >
                {copiedField === "msg" ? "Copied" : "Copy payload"}
              </button>
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="ecdlp-sig" className="text-[#5E504C]">
                  Signature hex (
                  {curve.id === "ed25519"
                    ? "64B canonical RFC 8032 R||S"
                    : `${curve.sigBytes}B canonical P1363 r||s · RFC 6979 low-s`}
                  )
                </label>
                <span className="font-mono text-[11px] text-[#84736D] tabular">
                  {cleanedSigLenBytes > 0
                    ? `${cleanedSigLenBytes}B`
                    : cleanedSigLenBytes === -1
                      ? "odd hex"
                      : `expect ${curve.sigBytes}B`}
                </span>
              </div>
              <textarea
                id="ecdlp-sig"
                rows={2}
                value={signatureHex}
                onChange={(e) => setSignatureHex(e.target.value)}
                placeholder={`Paste ${curve.sigBytes * 2}-char hex signature…`}
                spellCheck={false}
                className="w-full rounded-[3px] border border-[#1B1414]/20 bg-[#FAF7F1] p-2.5 font-mono text-xs text-[#1B1414] placeholder:text-[#84736D] focus:border-[#6D2222] outline-none resize-y [overflow-wrap:anywhere]"
              />
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <Button
                variant="secondary"
                size="md"
                disabled={checking || !handleValid || signatureHex.trim().length === 0}
                onClick={() => void handleCheck()}
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                <span>{checking ? "Checking…" : "Check locally"}</span>
              </Button>

              <Button
                variant="primary"
                size="md"
                disabled={!isCheckFreshAndValid || submitting}
                onClick={() => void handleSubmit()}
              >
                <Send className="h-3.5 w-3.5" />
                <span>{submitting ? "Submitting…" : "Submit proof"}</span>
              </Button>
            </div>

            {checkResult && checkedFingerprint === currentFingerprint && (
              <div
                className={cn(
                  "animate-reveal rounded-[3px] border px-3 py-2.5 text-xs flex items-start gap-2",
                  checkResult.valid
                    ? "border-[#27543E]/35 bg-[#27543E]/8 text-[#1B1414]"
                    : "border-[#A61C1C]/35 bg-[#A61C1C]/8 text-[#A61C1C]"
                )}
              >
                {checkResult.valid ? (
                  <CheckCircle2 className="h-4 w-4 text-[#27543E] shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle className="h-4 w-4 text-[#A61C1C] shrink-0 mt-0.5" />
                )}
                <div className="min-w-0">
                  <div className="font-medium">
                    {checkResult.valid
                      ? `Valid signature — verified via ${checkResult.engineLabel} (${checkResult.checkMs}ms)`
                      : `Invalid signature (${checkResult.engineLabel})`}
                  </div>
                  {checkResult.error && (
                    <div className="mt-0.5 font-mono text-[11px]">{checkResult.error}</div>
                  )}
                </div>
              </div>
            )}

            {submitSuccess && !isBrowserRhoCurve && (
              <div className="animate-reveal border-y border-[#27543E]/40 bg-[#27543E]/10 px-3 py-2.5 text-xs space-y-1">
                <div className="font-medium text-[#27543E]">
                  Recorded — Daily Rank #{submitSuccess.dailyRank}
                  {submitSuccess.isFirstBlood ? " · First Blood" : ""}
                </div>
                <div className="font-mono text-[11px] text-[#1B1414] tabular">
                  Elapsed from {utcDate} 00:00 UTC: {formatDurationMs(submitSuccess.submission.solveMs)}
                </div>
              </div>
            )}

            {submitError && <p className="text-xs text-[#A61C1C]">{submitError}</p>}
          </div>
        )}
      </section>
    </div>
  );
}
