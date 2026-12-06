import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router";
import {
  AlertCircle,
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cpu,
  Send,
  ShieldCheck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { DailyPubKeyCard } from "@/components/DailyPubKeyCard";
import {
  RhoCanvas,
  type BrowserSolvableCurveId,
  type RhoSolvedPayload,
} from "@/components/RhoCanvas";
import { RustCliQuickstart } from "@/components/RustCliQuickstart";
import { cn, formatDurationMs } from "@/lib/format";
import { useCopyFeedback } from "@/lib/useCopyFeedback";
import {
  checkSignatureInBrowser,
  derivePubkeyInBrowser,
  signWithScalarInBrowser,
  type BrowserCheckResult,
} from "@/lib/crypto";
import {
  fetchAnonHandle,
  getCachedAnonHandle,
  randomFallbackAnonHandle,
  submitProof,
  type CurveOverviewItem,
  type SubmitResponse,
} from "@/lib/api";
import { yearsToCrackBitcoinAtRate } from "@/lib/humanCopy";
import { canonicalMessage, validateHandle } from "@worker/curves";
import type { DerivedPublicKey } from "@worker/crypto";

interface ChallengeBenchProps {
  curve: CurveOverviewItem & { publicKey: DerivedPublicKey };
  round: number;
  utcDate: string;
  todayDate: string;
  beaconTimeSec: number;
  randomnessHex: string;
  proofsSlot?: ReactNode;
  onSubmitted: (resp: SubmitResponse) => void;
}

export function ChallengeBench({
  curve,
  round,
  utcDate,
  todayDate,
  beaconTimeSec,
  randomnessHex,
  proofsSlot,
  onSubmitted,
}: ChallengeBenchProps) {
  const userEditedHandleRef = useRef(false);
  const [defaultAnonHandle, setDefaultAnonHandle] = useState<string>(
    () => getCachedAnonHandle() ?? randomFallbackAnonHandle()
  );
  const [handle, setHandle] = useState<string>(() => getCachedAnonHandle() ?? "");

  useEffect(() => {
    let active = true;
    fetchAnonHandle().then((derived) => {
      if (!active) return;
      setDefaultAnonHandle(derived);
      if (!userEditedHandleRef.current) {
        setHandle(derived);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  function updateUserHandle(next: string) {
    userEditedHandleRef.current = true;
    setHandle(next);
  }
  const [signatureHex, setSignatureHex] = useState("");
  const [useCustomTestKey, setUseCustomTestKey] = useState(false);
  const [customPubKeyHex, setCustomPubKeyHex] = useState("");
  const [browserShelfOpen, setBrowserShelfOpen] = useState(false);
  const [submitDrawerOpen, setSubmitDrawerOpen] = useState(false);
  const { copiedKey, copy } = useCopyFeedback();

  const [browserPubKey, setBrowserPubKey] = useState<DerivedPublicKey | null>(null);
  const [keyMatchVerified, setKeyMatchVerified] = useState<boolean | null>(null);

  const [checking, setChecking] = useState(false);
  const [checkResult, setCheckResult] = useState<BrowserCheckResult | null>(null);
  const [checkedFingerprint, setCheckedFingerprint] = useState<string | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitSuccess, setSubmitSuccess] = useState<SubmitResponse | null>(null);
  const [solveMeta, setSolveMeta] = useState<string | null>(null);
  const [rhoSolved, setRhoSolved] = useState<RhoSolvedPayload | null>(null);

  const safeHandle = handle.trim();
  const handleValid = validateHandle(safeHandle);
  const isHistorical = utcDate < todayDate;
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
    setUseCustomTestKey(false);
    setCustomPubKeyHex("");
    setCheckResult(null);
    setCheckedFingerprint(null);
    setSubmitError(null);
    setSubmitSuccess(null);
    setSolveMeta(null);
    setRhoSolved(null);
    setBrowserShelfOpen(false);
    setSubmitDrawerOpen(false);
  }, [curve.id, round]);

  useEffect(() => {
    if (!rhoSolved || !handleValid) return;
    let active = true;
    const timer = window.setTimeout(() => {
      signWithScalarInBrowser(curve.id, round, safeHandle, rhoSolved.scalarHex)
        .then((sig) => {
          if (!active) return;
          setSignatureHex(sig);
          void handleCheck(sig, safeHandle);
        })
        .catch(() => {});
    }, 250);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [safeHandle, handleValid, rhoSolved?.scalarHex]);

  const activeCustomPk = useCustomTestKey ? customPubKeyHex.trim() : "";
  const currentFingerprint = `${curve.id}|${round}|${safeHandle}|${signatureHex.trim().toLowerCase()}|${activeCustomPk.toLowerCase()}`;
  const isCheckFreshAndValid =
    checkResult?.valid === true && checkedFingerprint === currentFingerprint;
  const matchesDailyChallengeKey =
    checkResult !== null &&
    checkResult.publicKey.compressedHex === (browserPubKey ?? curve.publicKey).compressedHex;
  const canSubmitProof = isCheckFreshAndValid && !useCustomTestKey && matchesDailyChallengeKey;

  const cleanedSigLenBytes = (() => {
    const clean = signatureHex.trim().replace(/^0x/i, "").replace(/\s+/g, "");
    return clean.length % 2 === 0 ? clean.length / 2 : -1;
  })();

  async function handleCheck(sigOverride?: string, handleOverride?: string) {
    const h = (handleOverride ?? safeHandle).trim();
    const s = (sigOverride ?? signatureHex).trim();
    if (!validateHandle(h)) {
      setCheckResult(null);
      setSubmitError(
        "Handle must be 1 to 15 ASCII letters, digits, or underscores ([A-Za-z0-9_])."
      );
      return;
    }
    if (!s) {
      setCheckResult(null);
      setSubmitError("Paste a hex signature before checking.");
      return;
    }
    if (useCustomTestKey && !customPubKeyHex.trim()) {
      setCheckResult(null);
      setSubmitError("Paste a test public key Q (hex) or uncheck custom test key.");
      return;
    }
    setSubmitError(null);
    setSubmitSuccess(null);
    setChecking(true);
    try {
      const pkOverride = useCustomTestKey ? customPubKeyHex.trim() : undefined;
      const res = await checkSignatureInBrowser(
        curve.id,
        round,
        randomnessHex,
        h,
        s,
        pkOverride
      );
      setCheckResult(res);
      setCheckedFingerprint(
        `${curve.id}|${round}|${h}|${s.toLowerCase()}|${(pkOverride ?? "").toLowerCase()}`
      );
    } catch (err) {
      setCheckResult(null);
      setSubmitError(err instanceof Error ? err.message : "Local verification error");
    } finally {
      setChecking(false);
    }
  }

  async function handleSubmit() {
    if (!canSubmitProof || !checkResult) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const resp = await submitProof({
        curveId: curve.id,
        round,
        handle: safeHandle,
        signatureHex: checkResult.normalizedSignatureHex,
        publicKeyHex: pk.compressedHex,
        clientMeta: solveMeta ?? `browser (${checkResult.engineLabel})`,
        computeMs: rhoSolved ? Math.max(1, Math.round(rhoSolved.elapsedMs)) : null,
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
    const siteOrigin =
      typeof window !== "undefined" ? window.location.origin : "https://ecdlp.live";
    const shareUrl = submitSuccess
      ? `${siteOrigin}/proof/${submitSuccess.submission.id}`
      : `${siteOrigin}/curve/${curve.id}?date=${utcDate}`;
    const text = [
      `ecdlp.live · ${utcDate} UTC (${curve.displayName})`,
      `Solved in ${formatDurationMs(rhoSolved.elapsedMs)} local browser WASM ${rhoSolved.mode === "mov" ? "Tate pairing MOV" : "Pollard's rho"} (${rhoSolved.ops.toLocaleString("en-US")} steps).`,
      submitSuccess
        ? `Verified proof #${submitSuccess.submission.id} · Solve time: ${formatDurationMs(submitSuccess.submission.solveMs)}`
        : `At this speed, a 256-bit curve would take ~${yearsToCrackBitcoinAtRate(rhoSolved.opsPerSec)} years.`,
      shareUrl,
    ].join("\n");
    copy("share", text);
  }

  const pk = browserPubKey ?? curve.publicKey;
  const isInstantBrowserCurve = curve.id === "ecdlp-36" || curve.id === "ss-36";
  const isShelvedBrowserCurve = curve.id === "ecdlp-52" || curve.id === "ss-52";
  const isNativeCliCurve =
    curve.id === "ecdlp-36" ||
    curve.id === "ecdlp-52" ||
    curve.id === "ecdlp-64" ||
    curve.id === "ss-36" ||
    curve.id === "ss-52";

  function renderBrowserSolverControls(curveKey: BrowserSolvableCurveId) {
    return (
      <div className="space-y-3">
        <RhoCanvas
          curveId={curveKey}
          round={round}
          randomnessHex={randomnessHex}
          handle={safeHandle || defaultAnonHandle}
          leadingControl={
            <label className="inline-flex items-center gap-2 text-xs text-[#5E504C]">
              <span>Handle</span>
              <input
                type="text"
                maxLength={15}
                pattern="[A-Za-z0-9_]{1,15}"
                value={handle}
                onChange={(e) => updateUserHandle(e.target.value)}
                placeholder={defaultAnonHandle}
                spellCheck={false}
                className="h-9 w-44 rounded-[3px] border border-[#1B1414]/22 bg-[#FAF7F1] px-2.5 font-mono text-xs text-[#1B1414] focus:border-[#6D2222]"
              />
            </label>
          }
          onSolved={(payload) => {
            const h = safeHandle || defaultAnonHandle;
            if (!safeHandle) setHandle(h);
            setRhoSolved(payload);
            setSignatureHex(payload.signatureHex);
            const engineTag = payload.mode === "mov" ? "browser-wasm-mov" : "browser-wasm-rho";
            setSolveMeta(
              `${engineTag} (${payload.ops.toLocaleString("en-US")} ops, ${formatDurationMs(payload.elapsedMs)}, ${Math.round(payload.opsPerSec / 1000)}k/s)`
            );
            void handleCheck(payload.signatureHex, h);
          }}
        />

        {rhoSolved && (
          <div
            data-testid="browser-solve-ready"
            className="animate-reveal flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-[3px] border border-[#27543E]/30 bg-[#27543E]/6 px-4 py-3 text-xs"
          >
            <div className="space-y-0.5 text-[#5E504C]">
              <div className="text-[#1B1414] font-medium">
                Solved via{" "}
                <span className="font-mono text-[#6D2222]">
                  {rhoSolved.mode === "mov" ? "MOV (G_T)" : "Pollard's rho (G₁)"}
                </span>{" "}
                in{" "}
                <span className="font-mono text-[#27543E]">
                  {formatDurationMs(rhoSolved.elapsedMs)}
                </span>{" "}
                · G₁ ECDSA signature verified locally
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
                  {copiedKey === "share" ? "Copied receipt" : "Copy share card"}
                </button>
              </div>
            </div>

            <Button
              variant="primary"
              size="sm"
              disabled={!canSubmitProof || submitting}
              onClick={() => void handleSubmit()}
            >
              <Send className="h-3.5 w-3.5" />
              <span>
                {submitting
                  ? "Submitting…"
                  : `Submit as ${safeHandle || defaultAnonHandle}`}
              </span>
            </Button>
          </div>
        )}

        {submitSuccess && (
          <div className="animate-reveal rounded-[3px] border border-[#27543E]/35 bg-[#27543E]/8 px-4 py-3 text-xs flex flex-wrap items-center justify-between gap-2.5">
            <div className="space-y-0.5">
              <div className="font-medium text-[#27543E]">
                Proof #{submitSuccess.submission.id} recorded · Daily Rank #{submitSuccess.dailyRank}
                {submitSuccess.isFirstBlood ? " · First Blood" : ""}
                {submitSuccess.isAllTimeRecord ? " · All-time record" : ""}
              </div>
              <div className="font-mono text-[#1B1414] tabular">
                Solve time: {formatDurationMs(submitSuccess.submission.solveMs)}
              </div>
            </div>
            <Link
              to={`/proof/${submitSuccess.submission.id}`}
              className="inline-flex items-center gap-1 font-medium text-[#6D2222] hover:underline"
            >
              <span>Open shareable proof card</span>
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        )}

        {submitError && <p className="text-xs text-[#A61C1C]">{submitError}</p>}
      </div>
    );
  }

  return (
    <div className="space-y-7">
      {/* Main Artifact: Signature Curve-Tinted Daily Public Key Q Band */}
      <DailyPubKeyCard
        pk={pk}
        round={round}
        utcDate={utcDate}
        isHistorical={isHistorical}
        beaconTimeSec={beaconTimeSec}
        randomnessHex={randomnessHex}
        keyMatchVerified={keyMatchVerified}
      />

      {/* Instant In-Browser Cracker (prominent on 36-bit Prime & Supersingular; idle canvas stays collapsed until Run) */}
      {isInstantBrowserCurve && (
        <section className="space-y-2.5">
          <h2 className="text-sm font-semibold text-[#1B1414]">
            {curve.id === "ss-36"
              ? "Solve in your browser (Tate pairing MOV or G₁ rho)"
              : "Solve in your browser"}
          </h2>
          {renderBrowserSolverControls(curve.id as BrowserSolvableCurveId)}
        </section>
      )}

      {/* Verified Proofs & Multi-Day Trend — promoted above the shelves */}
      {proofsSlot}

      {/* Shelved Tools — tucked cleanly out of the way until needed */}
      <section
        aria-label="Solver tools and manual submission"
        className="border-y border-[#1B1414]/12 divide-y divide-[#1B1414]/10"
      >
        {isShelvedBrowserCurve && (
          <div data-testid="browser-solver-shelf">
            <button
              type="button"
              aria-expanded={browserShelfOpen}
              onClick={() => setBrowserShelfOpen((v) => !v)}
              className="w-full flex items-center justify-between gap-3 py-3.5 text-left hover:text-[#6D2222] transition-colors cursor-pointer"
            >
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 min-w-0">
                <Cpu className="h-3.5 w-3.5 text-[#6D2222] shrink-0" />
                <span className="text-sm font-medium text-[#1B1414]">
                  Solve in your browser
                </span>
                <span className="text-xs text-[#6D5D57]">~1–2m in Rust/WASM</span>
              </div>
              {browserShelfOpen ? (
                <ChevronUp className="h-4 w-4 text-[#6D5D57] shrink-0" />
              ) : (
                <ChevronDown className="h-4 w-4 text-[#6D5D57] shrink-0" />
              )}
            </button>

            {browserShelfOpen && (
              <div className="animate-reveal pb-4">
                <div className="rounded-[3px] border border-[#1B1414]/12 bg-[#FAF7F1] p-4">
                  {renderBrowserSolverControls(curve.id as BrowserSolvableCurveId)}
                </div>
              </div>
            )}
          </div>
        )}

        {isNativeCliCurve && (
          <RustCliQuickstart
            curveId={curve.id}
            displayName={curve.displayName}
            round={round}
            handle={handle}
            onHandleChange={updateUserHandle}
            showHandleInput={!isInstantBrowserCurve}
          />
        )}

        <div>
          <button
            type="button"
            aria-expanded={submitDrawerOpen}
            onClick={() => setSubmitDrawerOpen((v) => !v)}
            className="w-full flex items-center justify-between gap-3 py-3.5 text-left hover:text-[#6D2222] transition-colors cursor-pointer"
          >
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 min-w-0">
              <ShieldCheck className="h-3.5 w-3.5 text-[#6D2222] shrink-0" />
              <span className="text-sm font-medium text-[#1B1414]">
                Submit a signature manually
              </span>
            </div>
            {submitDrawerOpen ? (
              <ChevronUp className="h-4 w-4 text-[#6D5D57] shrink-0" />
            ) : (
              <ChevronDown className="h-4 w-4 text-[#6D5D57] shrink-0" />
            )}
          </button>

          {submitDrawerOpen && (
            <div className="animate-reveal pb-4 space-y-4">
              <div className="rounded-[3px] border border-[#1B1414]/12 bg-[#FAF7F1] p-4 space-y-4">
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <label htmlFor="ecdlp-handle" className="text-[#5E504C]">
                      Handle (no @)
                    </label>
                    <span className="font-mono text-[11px] text-[#6D5D57] tabular">
                      {safeHandle.length}/15
                    </span>
                  </div>
                  <input
                    id="ecdlp-handle"
                    type="text"
                    maxLength={15}
                    pattern="[A-Za-z0-9_]{1,15}"
                    value={handle}
                    onChange={(e) => updateUserHandle(e.target.value)}
                    placeholder="satoshi"
                    autoComplete="off"
                    spellCheck={false}
                    className="w-full h-9 rounded-[3px] border border-[#1B1414]/22 bg-[#F4EFE6] px-3 font-mono text-sm text-[#1B1414] placeholder:text-[#574A45] focus:border-[#6D2222]"
                  />
                  {!handleValid && handle.length > 0 && (
                    <p className="text-xs text-[#A61C1C]">
                      1 to 15 ASCII letters, digits, or underscores only.
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 bg-[#F4EFE6] rounded-[2px] border border-[#1B1414]/10 px-3 py-2 text-xs">
                  <div className="min-w-0 flex-1">
                    <span className="text-[#6D5D57] mr-2">Sign UTF-8 message:</span>
                    <span className="font-mono text-[#6D2222] [overflow-wrap:anywhere] select-all">
                      {messagePreview}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => copy("msg", messagePreview)}
                    className="editorial-link text-xs text-[#5E504C] shrink-0 cursor-pointer"
                  >
                    {copiedKey === "msg" ? "Copied" : "Copy"}
                  </button>
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <label htmlFor="ecdlp-sig" className="text-[#5E504C]">
                      Signature hex (
                      {curve.id === "ed25519"
                        ? "64B canonical RFC 8032 R||S"
                        : `${curve.sigBytes}B IEEE P1363 r||s, low-s`}
                      )
                    </label>
                    <span className="font-mono text-[11px] text-[#6D5D57] tabular">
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
                    className="w-full rounded-[3px] border border-[#1B1414]/22 bg-[#F4EFE6] p-2.5 font-mono text-xs text-[#1B1414] placeholder:text-[#574A45] focus:border-[#6D2222] resize-y [overflow-wrap:anywhere]"
                  />
                </div>

                <div className="space-y-2">
                  <label className="inline-flex items-center gap-2 text-xs text-[#5E504C] cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={useCustomTestKey}
                      onChange={(e) => {
                        setUseCustomTestKey(e.target.checked);
                        setCheckResult(null);
                        setSubmitError(null);
                      }}
                      className="accent-[#6D2222] cursor-pointer"
                    />
                    <span>Verify against a custom test public key Q (dry run only)</span>
                  </label>

                  {useCustomTestKey && (
                    <div className="space-y-1">
                      <label htmlFor="ecdlp-test-pk" className="block text-xs text-[#5E504C]">
                        Test public key Q (
                        {curve.id === "ed25519"
                          ? "32B RFC 8032 compressed hex"
                          : curve.id === "bls12-381"
                            ? "SEC 1 compressed 02/03 (49B), IETF 48B compressed, or uncompressed 04 (97B) hex"
                            : "SEC 1 compressed 02/03 or uncompressed 04 hex"}
                        )
                      </label>
                      <input
                        id="ecdlp-test-pk"
                        type="text"
                        value={customPubKeyHex}
                        onChange={(e) => setCustomPubKeyHex(e.target.value)}
                        placeholder={
                          curve.id === "ed25519"
                            ? "Paste 64-char Ed25519 public key hex…"
                            : "Paste compressed (02/03…) or uncompressed (04…) SEC 1 hex…"
                        }
                        spellCheck={false}
                        className="w-full h-9 rounded-[3px] border border-[#1B1414]/22 bg-[#F4EFE6] px-3 font-mono text-xs text-[#1B1414] placeholder:text-[#574A45] focus:border-[#6D2222]"
                      />
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <Button
                    variant="secondary"
                    size="md"
                    disabled={
                      checking ||
                      !handleValid ||
                      signatureHex.trim().length === 0 ||
                      (useCustomTestKey && customPubKeyHex.trim().length === 0)
                    }
                    onClick={() => void handleCheck()}
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    <span>{checking ? "Checking…" : "Check locally"}</span>
                  </Button>

                  <Button
                    variant="primary"
                    size="md"
                    disabled={!canSubmitProof || submitting}
                    onClick={() => void handleSubmit()}
                  >
                    <Send className="h-3.5 w-3.5" />
                    <span>{submitting ? "Submitting…" : "Submit proof"}</span>
                  </Button>
                </div>

                {checkResult && checkedFingerprint === currentFingerprint && (
                  <div
                    data-testid="local-verify-result"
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
                    <div className="min-w-0 space-y-1">
                      <div className="font-medium">
                        {checkResult.valid
                          ? `Valid signature (${checkResult.engineLabel}, ${checkResult.checkMs}ms)`
                          : `Invalid signature (${checkResult.engineLabel})`}
                      </div>
                      <div className="font-mono text-[11px] text-[#5E504C] [overflow-wrap:anywhere]">
                        Public key Q:{" "}
                        <span className="text-[#1B1414]">
                          {checkResult.publicKey.compressedHex}
                        </span>
                        {!matchesDailyChallengeKey && (
                          <span className="ml-1.5 text-[#8A5B00]">
                            (custom test key, not today&apos;s challenge Q)
                          </span>
                        )}
                      </div>
                      {checkResult.error && (
                        <div className="font-mono text-[11px]">{checkResult.error}</div>
                      )}
                    </div>
                  </div>
                )}

                {submitSuccess && !isInstantBrowserCurve && !isShelvedBrowserCurve && (
                  <div className="animate-reveal rounded-[3px] border border-[#27543E]/40 bg-[#27543E]/10 px-3 py-2.5 text-xs space-y-1">
                    <div className="font-medium text-[#27543E]">
                      Recorded · Daily Rank #{submitSuccess.dailyRank}
                      {submitSuccess.isFirstBlood ? " · First Blood" : ""}
                    </div>
                    <div className="font-mono text-[11px] text-[#1B1414] tabular">
                      Solve time: {formatDurationMs(submitSuccess.submission.solveMs)}
                    </div>
                  </div>
                )}

                {submitError && !isInstantBrowserCurve && !isShelvedBrowserCurve && (
                  <p className="text-xs text-[#A61C1C]">{submitError}</p>
                )}
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
