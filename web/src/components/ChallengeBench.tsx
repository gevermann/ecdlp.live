import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router";
import {
  AlertCircle,
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Send,
  ShieldCheck,
} from "@/components/icons";
import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/CopyButton";
import { DailyPubKeyCard } from "@/components/DailyPubKeyCard";
import { Pow2, Sup } from "@/components/MathText";
import {
  RhoCanvas,
  type BrowserSolvableCurveId,
  type RhoSolvedPayload,
} from "@/components/RhoCanvas";
import { RustCliQuickstart } from "@/components/RustCliQuickstart";
import { isStagingEnvironment } from "@/components/StagingBanner";
import { cn, formatDurationMs, formatExactDurationMs } from "@/lib/format";
import { useCopyFeedback } from "@/lib/useCopyFeedback";
import {
  checkSignatureInBrowser,
  derivePubkeyInBrowser,
  signWithScalarInBrowser,
  type BrowserCheckResult,
} from "@/lib/crypto";
import {
  ApiError,
  fetchAnonHandle,
  fetchPendingStatus,
  getCachedAnonHandle,
  getSavedCustomHandle,
  randomFallbackAnonHandle,
  saveCustomHandle,
  submitProof,
  type CurveOverviewItem,
  type LeaderboardEntry,
  type PendingStatusResponse,
  type SubmitResponse,
} from "@/lib/api";
import { yearsToCrackBitcoinExp } from "@/lib/humanCopy";
import {
  BINDING_MAX_LEN,
  canonicalMessage,
  getActivePairingLadderCurves,
  getActivePrimeLadderCurves,
  getCurveMeta,
  HEX_INPUT_REGEX,
  isCurveActiveOnDate,
  OFFLINE_VALIDATION_MIN_SECURITY_BITS,
  requiresOfflineValidation,
  validateBinding,
  validateHandle,
  type CurveId,
} from "@worker/curves";
import type { DerivedPublicKey } from "@worker/crypto";

interface NextRungLink {
  to: string;
  label: string;
  secondary?: { to: string; label: string };
}

function resolveNextRungLink(curveId: CurveId, todayDate: string): NextRungLink | undefined {
  if (curveId === "ecdlp-36") {
    return {
      to: "/curve/ecdlp-52",
      label: "Next: ECDLP-52 (~8s in browser)",
      secondary: { to: "/curve/ss-36", label: "or SS-36 (pairing track)" },
    };
  }
  if (curveId === "ecdlp-52") {
    return { to: "/curve/ecdlp-64", label: "Next: ECDLP-64 (Rust CLI)" };
  }
  if (curveId === "ss-36") {
    return { to: "/curve/ss-52", label: "Next: SS-52 (~10s in browser)" };
  }
  const includeScheduled = isStagingEnvironment();
  if (curveId === "ss-192") {
    const nextMain = isCurveActiveOnDate("bn-96", todayDate, includeScheduled)
      ? { to: "/curve/bn-96", label: "Next: BN-96" }
      : { to: "/curve/mnt4-126", label: "Next: MNT4-126" };
    return {
      ...nextMain,
      secondary: isCurveActiveOnDate("ss-224", todayDate, includeScheduled)
        ? { to: "/curve/ss-224", label: "or SS-224 (auxiliary)" }
        : { to: "/curve/ss-256", label: "or SS-256 (auxiliary)" },
    };
  }
  if (curveId === "ss-224") {
    return { to: "/curve/ss-256", label: "Next: SS-256" };
  }
  if (curveId === "ss-256") {
    return isCurveActiveOnDate("ss-320", todayDate, includeScheduled)
      ? { to: "/curve/ss-320", label: "Next: SS-320" }
      : { to: "/curve/mnt4-126", label: "Next: MNT4-126" };
  }
  if (curveId === "ss-320") {
    return isCurveActiveOnDate("ss-384", todayDate, includeScheduled)
      ? { to: "/curve/ss-384", label: "Next: SS-384" }
      : { to: "/curve/bn-128", label: "Next: BN-128" };
  }
  if (curveId === "ss-384") {
    return { to: "/curve/bn-128", label: "Next: BN-128" };
  }
  const meta = getCurveMeta(curveId);
  if (meta.belowProductionLine || meta.auxiliary) return undefined;
  const ladder =
    meta.track === "pairing"
      ? getActivePairingLadderCurves(todayDate, includeScheduled)
      : getActivePrimeLadderCurves(todayDate, includeScheduled);
  const idx = ladder.findIndex((c) => c.id === curveId);
  if (idx < 0 || idx + 1 >= ladder.length) return undefined;
  const next = ladder[idx + 1];
  if (next.belowProductionLine) return undefined;
  return {
    to: `/curve/${next.id}`,
    label: `Next: ${next.displayName}`,
  };
}

interface ChallengeBenchProps {
  curve: CurveOverviewItem & { publicKey: DerivedPublicKey };
  round: number;
  utcDate: string;
  todayDate: string;
  beaconTimeSec: number;
  randomnessHex: string;
  dailyEntries?: LeaderboardEntry[];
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
  dailyEntries = [],
  proofsSlot,
  onSubmitted,
}: ChallengeBenchProps) {
  const savedCustom = getSavedCustomHandle();
  const userEditedHandleRef = useRef(Boolean(savedCustom));
  const browserHandleInputRef = useRef<HTMLInputElement | null>(null);
  const manualHandleInputRef = useRef<HTMLInputElement | null>(null);
  const [defaultAnonHandle, setDefaultAnonHandle] = useState<string>(
    () => getCachedAnonHandle() ?? randomFallbackAnonHandle()
  );
  const [handle, setHandle] = useState<string>(
    () => savedCustom ?? getCachedAnonHandle() ?? ""
  );

  const isInstantBrowserCurve = curve.id === "ecdlp-36" || curve.id === "ss-36";
  const isFiftyTwoBrowserCurve = curve.id === "ecdlp-52" || curve.id === "ss-52";
  const isBrowserSolvableCurve = isInstantBrowserCurve || isFiftyTwoBrowserCurve;

  const [binding, setBinding] = useState("");
  const [bindingOpen, setBindingOpen] = useState(false);
  const [manualComputeMs, setManualComputeMs] = useState("");
  const [signatureHex, setSignatureHex] = useState("");
  const [useCustomTestKey, setUseCustomTestKey] = useState(false);
  const [customPubKeyHex, setCustomPubKeyHex] = useState("");
  const [submitDrawerOpen, setSubmitDrawerOpen] = useState(false);
  const { copiedKey, copy } = useCopyFeedback();

  // Only fetch an IP-derived anon handle when needed (solvable curve or manual drawer open)
  // and when the user does not already have a saved custom handle.
  useEffect(() => {
    if (userEditedHandleRef.current) return;
    if (!isBrowserSolvableCurve && !submitDrawerOpen) return;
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
  }, [isBrowserSolvableCurve, submitDrawerOpen]);

  function updateUserHandle(next: string) {
    userEditedHandleRef.current = true;
    const bounded = next.slice(0, 15);
    setHandle(bounded);
    if (bounded.trim() === "" || validateHandle(bounded.trim())) {
      saveCustomHandle(bounded);
    }
    setSubmitError(null);
    setSubmitConflict(null);
    const recordedHandle =
      submitSuccess?.status === "pending_validation"
        ? submitSuccess.receipt.handle
        : submitSuccess?.submission.handle;
    if (recordedHandle && recordedHandle.toLowerCase() !== bounded.trim().toLowerCase()) {
      setSubmitSuccess(null);
      setReceiptPoll(null);
    }
  }

  const [browserPubKey, setBrowserPubKey] = useState<DerivedPublicKey | null>(null);
  const [keyMatchVerified, setKeyMatchVerified] = useState<boolean | null>(null);

  const [checking, setChecking] = useState(false);
  const [checkResult, setCheckResult] = useState<BrowserCheckResult | null>(null);
  const [checkedFingerprint, setCheckedFingerprint] = useState<string | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitConflict, setSubmitConflict] = useState<{
    message: string;
    existingId?: number;
    isReusedNonce?: boolean;
  } | null>(null);
  const [submitSuccess, setSubmitSuccess] = useState<SubmitResponse | null>(null);
  const [receiptPoll, setReceiptPoll] = useState<PendingStatusResponse | null>(null);
  const [pollingReceipt, setPollingReceipt] = useState(false);
  const [solveMeta, setSolveMeta] = useState<string | null>(null);
  const [rhoSolved, setRhoSolved] = useState<RhoSolvedPayload | null>(null);

  const safeHandle = handle.trim();
  const handleValid = validateHandle(safeHandle);
  const safeBinding = binding.trim();
  const bindingValid = safeBinding.length === 0 || validateBinding(safeBinding);
  const existingTodayEntry = safeHandle
    ? dailyEntries.find((e) => e.handle.toLowerCase() === safeHandle.toLowerCase()) ?? null
    : null;
  const acceptedSubmit =
    submitSuccess && submitSuccess.status !== "pending_validation" ? submitSuccess : null;
  const pendingSubmit =
    submitSuccess && submitSuccess.status === "pending_validation" ? submitSuccess : null;
  const alreadyRecordedHandle =
    acceptedSubmit?.submission.handle ?? pendingSubmit?.receipt.handle ?? null;
  const alreadyRecordedForHandle = Boolean(
    alreadyRecordedHandle && alreadyRecordedHandle.toLowerCase() === safeHandle.toLowerCase()
  );
  const isHistorical = utcDate < todayDate;
  const isScheduledPreview = Boolean(curve.startDate && curve.startDate > todayDate);
  const isQuarantinedCurve = requiresOfflineValidation(curve.id);
  const parsedManualComputeMs = (() => {
    const t = manualComputeMs.trim();
    if (!t) return null;
    if (!/^\d+$/.test(t)) return Number.NaN;
    const n = Number(t);
    if (!Number.isSafeInteger(n) || n < 0 || n > 31_536_000_000) return Number.NaN;
    return n;
  })();
  const manualComputeValid = !Number.isNaN(parsedManualComputeMs);
  const messagePreview = canonicalMessage(
    curve.id,
    round,
    handleValid ? safeHandle : "<handle>",
    bindingValid && safeBinding.length > 0 ? safeBinding : null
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
    setBinding("");
    setBindingOpen(false);
    setManualComputeMs("");
    setSignatureHex("");
    setUseCustomTestKey(false);
    setCustomPubKeyHex("");
    setCheckResult(null);
    setCheckedFingerprint(null);
    setSubmitError(null);
    setSubmitConflict(null);
    setSubmitSuccess(null);
    setReceiptPoll(null);
    setSolveMeta(null);
    setRhoSolved(null);
    setSubmitDrawerOpen(false);
  }, [curve.id, round]);

  useEffect(() => {
    if (!rhoSolved || !handleValid || !bindingValid) return;
    let active = true;
    const activeBinding = safeBinding.length > 0 ? safeBinding : null;
    const timer = window.setTimeout(() => {
      signWithScalarInBrowser(curve.id, round, safeHandle, rhoSolved.scalarHex, activeBinding)
        .then((sig) => {
          if (!active) return;
          setSignatureHex(sig);
          void handleCheck(sig, safeHandle, activeBinding);
        })
        .catch(() => {});
    }, 250);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [safeHandle, handleValid, safeBinding, bindingValid, rhoSolved?.scalarHex]);

  const activeCustomPk = useCustomTestKey ? customPubKeyHex.trim() : "";
  const currentFingerprint = `${curve.id}|${round}|${safeHandle}|${safeBinding}|${signatureHex.trim().toLowerCase()}|${activeCustomPk.toLowerCase()}`;
  const isCheckFreshAndValid =
    checkResult?.valid === true && checkedFingerprint === currentFingerprint;
  const matchesDailyChallengeKey =
    checkResult !== null &&
    checkResult.publicKey.compressedHex === (browserPubKey ?? curve.publicKey).compressedHex;
  const canSubmitProof =
    isCheckFreshAndValid &&
    !useCustomTestKey &&
    !isScheduledPreview &&
    manualComputeValid &&
    matchesDailyChallengeKey &&
    !alreadyRecordedForHandle &&
    !existingTodayEntry;

  function focusHandleInput() {
    const target = isBrowserSolvableCurve
      ? browserHandleInputRef.current
      : manualHandleInputRef.current;
    if (target) {
      target.focus();
      target.select();
    }
  }

  const sigTrimmed = signatureHex.trim();
  const sigHexCharsValid = sigTrimmed.length === 0 || HEX_INPUT_REGEX.test(sigTrimmed);
  const customPkTrimmed = customPubKeyHex.trim();
  const customPkHexCharsValid =
    !useCustomTestKey || customPkTrimmed.length === 0 || HEX_INPUT_REGEX.test(customPkTrimmed);

  const cleanedSigLenBytes = (() => {
    if (sigTrimmed.length === 0) return 0;
    if (!sigHexCharsValid) return -2;
    const clean = sigTrimmed.replace(/^0x/i, "").replace(/[\s:]+/g, "");
    return clean.length % 2 === 0 ? clean.length / 2 : -1;
  })();

  async function handleCheck(
    sigOverride?: string,
    handleOverride?: string,
    bindingOverride?: string | null
  ) {
    const h = (handleOverride ?? safeHandle).trim();
    const b = (bindingOverride !== undefined ? (bindingOverride ?? "") : safeBinding).trim();
    const s = (sigOverride ?? signatureHex).trim();
    if (!validateHandle(h)) {
      setCheckResult(null);
      setSubmitError(
        "Handle must be 1 to 15 ASCII letters, digits, or underscores ([A-Za-z0-9_])."
      );
      return;
    }
    if (b.length > 0 && !validateBinding(b)) {
      setCheckResult(null);
      setSubmitError(
        `Identity binding must be 1 to ${BINDING_MAX_LEN} URL-safe ASCII characters ([A-Za-z0-9_-]).`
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
        pkOverride,
        b || null
      );
      setCheckResult(res);
      setCheckedFingerprint(
        `${curve.id}|${round}|${h}|${b}|${s.toLowerCase()}|${(pkOverride ?? "").toLowerCase()}`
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
    setSubmitConflict(null);
    try {
      const resp = await submitProof({
        curveId: curve.id,
        round,
        handle: safeHandle,
        binding: safeBinding || null,
        signatureHex: checkResult.normalizedSignatureHex,
        publicKeyHex: pk.compressedHex,
        clientMeta: solveMeta ?? `browser (${checkResult.engineLabel})`,
        computeMs: rhoSolved
          ? Math.max(1, Math.round(rhoSolved.elapsedMs))
          : parsedManualComputeMs !== null && !Number.isNaN(parsedManualComputeMs)
            ? parsedManualComputeMs
            : null,
      });
      setSubmitSuccess(resp);
      setReceiptPoll(null);
      onSubmitted(resp);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setSubmitConflict({
          message: err.message,
          existingId: err.existingId,
          isReusedNonce: err.code === "reused_nonce",
        });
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
      if (status.status !== "pending_validation" && submitSuccess) {
        onSubmitted(submitSuccess);
      }
    } catch {
      // Keep current receipt visible
    } finally {
      setPollingReceipt(false);
    }
  }

  function copyShareCard() {
    if (!rhoSolved) return;
    const siteOrigin =
      typeof window !== "undefined" ? window.location.origin : "https://ecdlp.live";
    const shareUrl = acceptedSubmit
      ? `${siteOrigin}/proof/${acceptedSubmit.submission.id}`
      : `${siteOrigin}/curve/${curve.id}?date=${utcDate}`;
    const text = [
      `ecdlp.live · ${utcDate} UTC (${curve.displayName})`,
      `Solved in ${formatExactDurationMs(rhoSolved.elapsedMs)} local browser WASM ${rhoSolved.mode === "mov" ? "Tate pairing MOV" : "Pollard's rho"} (${rhoSolved.ops.toLocaleString("en-US")} steps).`,
      acceptedSubmit
        ? `Verified proof #${acceptedSubmit.submission.id} · Solve time: ${formatDurationMs(acceptedSubmit.submission.solveMs)}`
        : `At this speed, a 256-bit curve would take ~10^${yearsToCrackBitcoinExp(rhoSolved.opsPerSec)} years.`,
      shareUrl,
    ].join("\n");
    copy("share", text);
  }

  const pk = browserPubKey ?? curve.publicKey;
  const isNativeCliCurve =
    curve.id === "ecdlp-36" ||
    curve.id === "ecdlp-52" ||
    curve.id === "ecdlp-64" ||
    curve.id === "ss-36" ||
    curve.id === "ss-52";
  const nextRung = resolveNextRungLink(curve.id, todayDate);

  function renderConflictNotice() {
    if (!submitConflict) return null;
    return (
      <div
        role="alert"
        className="ledger-status border-l-2 border-crimson/70 bg-crimson/[0.05] px-3.5 py-2.5 text-xs text-ink space-y-1.5"
      >
        <p className="text-crimson font-medium">{submitConflict.message}</p>
        {!submitConflict.isReusedNonce && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-ink-secondary">
            <span>
              {rhoSolved
                ? "Pick a custom handle above to re-sign without re-solving."
                : "Try a custom handle above to record your own entry."}
            </span>
            <button
              type="button"
              onClick={focusHandleInput}
              className="editorial-link font-medium text-oxblood cursor-pointer"
            >
              Change handle
            </button>
            {submitConflict.existingId && (
              <Link
                to={`/proof/${submitConflict.existingId}`}
                className="editorial-link text-ink-secondary"
              >
                View proof #{submitConflict.existingId}
              </Link>
            )}
          </div>
        )}
      </div>
    );
  }

  function renderBrowserSolverControls(curveKey: BrowserSolvableCurveId) {
    return (
      <div className="space-y-3">
        <RhoCanvas
          curveId={curveKey}
          round={round}
          randomnessHex={randomnessHex}
          publicKeyHex={(browserPubKey ?? curve.publicKey).compressedHex}
          handle={handleValid ? safeHandle : defaultAnonHandle}
          leadingControl={
            <label className="inline-flex items-center gap-2 text-xs text-ink-muted">
              <span>Handle</span>
              <input
                ref={browserHandleInputRef}
                id="ecdlp-browser-handle"
                name="handle"
                type="text"
                maxLength={15}
                pattern="[A-Za-z0-9_]{1,15}"
                value={handle}
                onChange={(e) => updateUserHandle(e.target.value)}
                placeholder={defaultAnonHandle}
                spellCheck={false}
                className="ledger-input h-9 w-44 border-0 border-b border-ink/24 bg-paper-lift/55 px-2.5 py-2 text-sm text-ink placeholder:text-ink-muted/75 focus:border-oxblood focus:bg-paper-lift/95 focus:outline-none transition-colors"
              />
            </label>
          }
          onSolved={(payload) => {
            const h = handleValid ? safeHandle : defaultAnonHandle;
            if (!handleValid) setHandle(h);
            setRhoSolved(payload);
            setSignatureHex(payload.signatureHex);
            setSubmitError(null);
            setSubmitConflict(null);
            const engineTag = payload.mode === "mov" ? "browser-wasm-mov" : "browser-wasm-rho";
            setSolveMeta(
              `${engineTag} (${payload.ops.toLocaleString("en-US")} ops, ${formatExactDurationMs(payload.elapsedMs)}, ${Math.round(payload.opsPerSec / 1000)}k/s)`
            );
            void handleCheck(payload.signatureHex, h);
          }}
        />

        {rhoSolved && (
          <div
            data-testid="browser-solve-ready"
            className="ledger-status animate-reveal flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-l-2 border-moss/70 bg-moss/[0.05] px-3.5 py-2.5 text-xs"
          >
            <div className="space-y-0.5 text-ink-subtle">
              <div className="text-ink font-medium">
                Solved via{" "}
                <span className="font-semibold text-oxblood">
                  {rhoSolved.mode === "mov" ? "Tate pairing MOV" : "Pollard's rho"}
                </span>{" "}
                in{" "}
                <span className="font-semibold text-moss tabular">
                  {formatExactDurationMs(rhoSolved.elapsedMs)}
                </span>{" "}
                · ECDSA signature verified locally
              </div>
              <div>
                At this speed, a 256-bit curve takes ~
                <span className="font-semibold text-ink tabular">
                  10<Sup>{yearsToCrackBitcoinExp(rhoSolved.opsPerSec)}</Sup>
                </span>{" "}
                years ·{" "}
                <button
                  type="button"
                  onClick={copyShareCard}
                  className="editorial-link text-oxblood cursor-pointer"
                >
                  {copiedKey === "share" ? "Copied receipt" : "Copy share card"}
                </button>
              </div>
              {existingTodayEntry && !alreadyRecordedForHandle && (
                <div className="pt-0.5 text-oxblood">
                  <span className="font-semibold">{existingTodayEntry.handle}</span> already solved
                  today (proof #{existingTodayEntry.id}).{" "}
                  <button
                    type="button"
                    onClick={focusHandleInput}
                    className="editorial-link font-medium text-oxblood cursor-pointer"
                  >
                    Pick a custom handle
                  </button>{" "}
                  to re-sign instantly.
                </div>
              )}
            </div>

            {alreadyRecordedForHandle ? (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-moss shrink-0">
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span>Recorded as {alreadyRecordedHandle}</span>
              </span>
            ) : (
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
            )}
          </div>
        )}

        {acceptedSubmit && (
          <div className="ledger-status animate-reveal border-l-2 border-moss/75 bg-moss/[0.06] px-3.5 py-2.5 text-xs space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="space-y-0.5">
                <div className="font-medium text-moss">
                  Proof #{acceptedSubmit.submission.id} recorded · Daily Rank #
                  {acceptedSubmit.dailyRank}
                  {acceptedSubmit.isFirstBlood ? " · First solve today" : ""}
                  {acceptedSubmit.isAllTimeRecord ? " · All-time record" : ""}
                </div>
                <div className="text-ink tabular">
                  Elapsed since drop: {formatDurationMs(acceptedSubmit.submission.solveMs)}
                  {acceptedSubmit.submission.computeMs != null && (
                    <span className="text-ink-secondary">
                      {" "}
                      · self-reported compute: {formatExactDurationMs(acceptedSubmit.submission.computeMs)}
                    </span>
                  )}
                </div>
              </div>
              <Link
                to={`/proof/${acceptedSubmit.submission.id}`}
                className="inline-flex items-center gap-1 font-medium text-oxblood hover:underline"
              >
                <span>Open shareable proof card</span>
                <ArrowUpRight className="h-3.5 w-3.5" />
              </Link>
            </div>

            {nextRung && (
              <div className="pt-2 border-t border-moss/20 flex flex-wrap items-center gap-x-4 gap-y-1.5">
                <Link
                  to={nextRung.to}
                  className="inline-flex items-center gap-1 font-medium text-ink hover:text-oxblood transition-colors"
                >
                  <span>{nextRung.label}</span>
                  <ArrowRight className="h-3.5 w-3.5 text-oxblood" />
                </Link>
                {nextRung.secondary && (
                  <Link
                    to={nextRung.secondary.to}
                    className="editorial-link text-ink-secondary hover:text-oxblood"
                  >
                    {nextRung.secondary.label}
                  </Link>
                )}
              </div>
            )}
          </div>
        )}

        {renderConflictNotice()}
        {submitError && (
          <div
            role="alert"
            className="ledger-status border-l-2 border-crimson/70 bg-crimson/[0.05] px-3.5 py-2.5 text-xs text-crimson"
          >
            {submitError}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {/* Unified Challenge Workbench: Public Key Q + Solve/CLI/Submit actions grouped together */}
      <div className="space-y-5">
        <div className="space-y-0">
          <DailyPubKeyCard
            pk={pk}
            round={round}
            utcDate={utcDate}
            isHistorical={isHistorical}
            isScheduledPreview={isScheduledPreview}
            startDate={curve.startDate}
            beaconTimeSec={beaconTimeSec}
            randomnessHex={randomnessHex}
            keyMatchVerified={keyMatchVerified}
          />

          {/* For non-browser curves, attach CLI + Manual Submit directly beneath Q so the workbench stays cohesive */}
          {!isBrowserSolvableCurve && (
            <section
              aria-label="Solver tools and manual submission"
              className="border-b border-ink/12 divide-y divide-ink/12"
            >
              {isNativeCliCurve && (
                <RustCliQuickstart
                  curveId={curve.id}
                  displayName={curve.displayName}
                  round={round}
                  handle={handle}
                  onHandleChange={updateUserHandle}
                  showHandleInput={true}
                />
              )}

              <div>
                <button
                  type="button"
                  aria-expanded={submitDrawerOpen}
                  onClick={() => setSubmitDrawerOpen((v) => !v)}
                  className="w-full flex items-center justify-between gap-3 py-3.5 text-left hover:text-oxblood transition-colors cursor-pointer"
                >
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 min-w-0">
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

                {submitDrawerOpen && renderManualSubmitDrawer()}
              </div>
            </section>
          )}
        </div>

        {/* In-Browser Cracker directly below Q on browser-solvable curves (36b & 52b), followed by CLI/manual tools */}
        {isBrowserSolvableCurve && (
          <>
            <section className="space-y-3 pt-1">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="font-editorial text-[22px] font-medium tracking-[-0.015em] text-ink">
                  Solve in your browser
                </h2>
                {isFiftyTwoBrowserCurve && (
                  <span className="text-xs text-ink-muted tabular">
                    ~5–15s in local Rust/WASM
                  </span>
                )}
              </div>
              {renderBrowserSolverControls(curve.id as BrowserSolvableCurveId)}
            </section>

            <section
              aria-label="Solver tools and manual submission"
              className="border-y border-ink/12 divide-y divide-ink/12"
            >
              {isNativeCliCurve && (
                <RustCliQuickstart
                  curveId={curve.id}
                  displayName={curve.displayName}
                  round={round}
                  handle={handle}
                  onHandleChange={updateUserHandle}
                  showHandleInput={false}
                />
              )}

              <div>
                <button
                  type="button"
                  aria-expanded={submitDrawerOpen}
                  onClick={() => setSubmitDrawerOpen((v) => !v)}
                  className="w-full flex items-center justify-between gap-3 py-3.5 text-left hover:text-oxblood transition-colors cursor-pointer"
                >
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 min-w-0">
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

                {submitDrawerOpen && renderManualSubmitDrawer()}
              </div>
            </section>
          </>
        )}
      </div>

      {/* Verified Proofs & Multi-Day Trend */}
      {proofsSlot}
    </div>
  );

  function renderManualSubmitDrawer() {
    return (
      <div className="animate-reveal pb-5 pt-1">
              <div className="border-l-2 border-ink/18 pl-4 space-y-4">
                {isScheduledPreview && curve.startDate && (
                  <div className="ledger-status border-l-2 border-ochre/70 bg-ochre/[0.06] px-3.5 py-2 text-xs text-ink-body leading-relaxed">
                    <span className="font-medium text-ochre">Staging preview only:</span>{" "}
                    {curve.displayName} activates on{" "}
                    <span className="font-medium text-ink">{curve.startDate} 00:00 UTC</span>. You
                    can dry-run local verification below; submissions open once the first live round
                    publishes.
                  </div>
                )}

                {!isScheduledPreview && isQuarantinedCurve && (
                  <div className="ledger-status border-l-2 border-ochre/65 bg-ochre/[0.05] px-3.5 py-2 text-xs text-ink-body leading-relaxed">
                    <span className="font-medium text-ink">Offline audit applies:</span> submissions
                    at or above <Pow2 exp={OFFLINE_VALIDATION_MIN_SECURITY_BITS} /> or below the
                    Production Use Line lock your elapsed time on receipt (HTTP 202) and stay
                    private until offline verification completes.
                  </div>
                )}

                <div className="space-y-1">
                  <div className="flex items-center justify-between px-2.5 text-xs">
                    <label htmlFor="ecdlp-handle" className="text-ink-muted">
                      Handle (no @)
                    </label>
                    <span className="text-xs text-ink-muted tabular">
                      {safeHandle.length}/15
                    </span>
                  </div>
                  <input
                    ref={manualHandleInputRef}
                    id="ecdlp-handle"
                    type="text"
                    maxLength={15}
                    pattern="[A-Za-z0-9_]{1,15}"
                    value={handle}
                    onChange={(e) => updateUserHandle(e.target.value)}
                    placeholder="example_solver"
                    autoComplete="off"
                    spellCheck={false}
                    className="ledger-input w-full border-0 border-b border-ink/24 bg-paper-lift/55 px-2.5 py-2 text-sm text-ink placeholder:text-ink-muted/75 focus:border-oxblood focus:bg-paper-lift/95 focus:outline-none transition-colors"
                  />
                  {!handleValid && handle.length > 0 && (
                    <p className="px-2.5 text-xs text-crimson">
                      1 to 15 ASCII letters, digits, or underscores only.
                    </p>
                  )}
                </div>

                <div className="space-y-2">
                  <button
                    type="button"
                    aria-expanded={bindingOpen}
                    data-testid="toggle-binding-input"
                    onClick={() => setBindingOpen((v) => !v)}
                    className="inline-flex items-center gap-1.5 px-2.5 text-xs text-ink-muted hover:text-oxblood transition-colors cursor-pointer"
                  >
                    <span className="editorial-link">
                      {bindingOpen
                        ? "Hide identity binding"
                        : safeBinding.length > 0
                          ? `Identity binding (${safeBinding.length} chars)`
                          : "Add identity binding (optional)"}
                    </span>
                    {bindingOpen ? (
                      <ChevronUp className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5" />
                    )}
                  </button>

                  {bindingOpen && (
                    <div className="space-y-1">
                      <div className="flex items-center justify-between px-2.5 text-xs">
                        <label htmlFor="ecdlp-binding" className="text-ink-muted">
                          Identity binding (optional commitment)
                        </label>
                        <span className="text-xs text-ink-muted tabular">
                          {safeBinding.length}/{BINDING_MAX_LEN}
                        </span>
                      </div>
                      <input
                        id="ecdlp-binding"
                        data-testid="ecdlp-binding-input"
                        type="text"
                        maxLength={BINDING_MAX_LEN}
                        pattern="[A-Za-z0-9_\-]{1,256}"
                        value={binding}
                        onChange={(e) => {
                          setBinding(e.target.value.slice(0, BINDING_MAX_LEN));
                          setSubmitError(null);
                        }}
                        placeholder="SHA-512 hex or base64url commitment (1 to 256 chars)"
                        autoComplete="off"
                        spellCheck={false}
                        className="ledger-input w-full border-0 border-b border-ink/24 bg-paper-lift/55 px-2.5 py-2 font-mono text-xs text-ink placeholder:text-ink-muted/75 focus:border-oxblood focus:bg-paper-lift/95 focus:outline-none transition-colors"
                      />
                      {!bindingValid ? (
                        <p className="px-2.5 text-xs text-crimson">
                          1 to {BINDING_MAX_LEN} URL-safe ASCII characters only ([A-Za-z0-9_-], no spaces or |).
                        </p>
                      ) : (
                        <p className="px-2.5 text-[11px] text-ink-muted leading-relaxed">
                          Case-preserving. Appends <code className="font-mono text-ink">|&lt;binding&gt;</code> to
                          the signed payload so anonymous solvers can bind high-entropy commitments.
                        </p>
                      )}
                    </div>
                  )}
                </div>

                <div className="ledger-status flex flex-wrap items-center justify-between gap-2 border-l-2 border-oxblood/45 bg-paper-lift/55 px-3.5 py-2 text-xs">
                  <div className="min-w-0 flex-1">
                    <span className="text-ink-muted mr-2">Sign UTF-8 message</span>
                    <span className="font-mono text-oxblood [overflow-wrap:anywhere] select-all">
                      {messagePreview}
                    </span>
                  </div>
                  <CopyButton
                    copied={copiedKey === "msg"}
                    onClick={() => copy("msg", messagePreview)}
                  />
                </div>

                {curve.id === "fourq" && (
                  <p className="text-xs leading-relaxed text-ink-secondary">
                    <span className="font-medium text-ink">Strict SchnorrQ rules:</span> 64-byte{" "}
                    <code className="font-mono text-ink">R || S</code> where{" "}
                    <code className="font-mono text-ink">R = [r]G</code> is 32B FourQlib compressed
                    (prime-order subgroup <code className="font-mono text-ink">[N]R = O</code>, bit
                    127 clear, <code className="font-mono text-ink">y0, y1 &lt; 2<Sup>127</Sup> − 1</code>),{" "}
                    <code className="font-mono text-ink">
                      h = LE(SHA-512(R || Q || msg)[0..32]) mod N
                    </code>
                    , and{" "}
                    <code className="font-mono text-ink">S = (r − h·a) mod N</code> (32B LE,
                    strictly <code className="font-mono text-ink">0 ≤ S &lt; N</code>), verified
                    cofactorless via{" "}
                    <code className="font-mono text-ink">[S]G + [h]Q = R</code>.
                  </p>
                )}

                <div className="space-y-1">
                  <div className="flex items-center justify-between px-2.5 text-xs">
                    <label htmlFor="ecdlp-sig" className="text-ink-muted">
                      Signature hex (
                      {curve.id === "ed25519"
                        ? "64B canonical RFC 8032 R||S"
                        : curve.id === "ed448"
                          ? "114B canonical RFC 8032 PureEd448 R||S"
                          : curve.id === "fourq"
                            ? "64B strict SchnorrQ R||S, 0 ≤ S < N"
                            : `${curve.sigBytes}B IEEE P1363 r||s, low-s`}
                      )
                    </label>
                    <span
                      className={cn(
                        "text-xs tabular",
                        cleanedSigLenBytes === -2 ? "text-crimson font-medium" : "text-ink-muted"
                      )}
                    >
                      {cleanedSigLenBytes > 0
                        ? `${cleanedSigLenBytes}B`
                        : cleanedSigLenBytes === -2
                          ? "invalid hex"
                          : cleanedSigLenBytes === -1
                            ? "odd hex"
                            : `expect ${curve.sigBytes}B`}
                    </span>
                  </div>
                  <textarea
                    id="ecdlp-sig"
                    rows={2}
                    maxLength={512}
                    value={signatureHex}
                    onChange={(e) => setSignatureHex(e.target.value.slice(0, 512))}
                    placeholder={`Paste ${curve.sigBytes * 2}-char hex signature…`}
                    autoComplete="off"
                    spellCheck={false}
                    className="ledger-textarea w-full border-0 border-y border-ink/18 bg-paper-lift/55 px-3 py-2.5 font-mono text-xs leading-relaxed text-ink placeholder:text-ink-muted/75 focus:border-oxblood focus:bg-paper-lift/95 focus:outline-none transition-colors resize-y [overflow-wrap:anywhere]"
                  />
                  {!sigHexCharsValid && (
                    <p className="px-2.5 text-xs text-crimson">
                      Hex characters only (0–9, a–f, optional 0x prefix).
                    </p>
                  )}
                </div>

                {!isBrowserSolvableCurve && (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between px-2.5 text-xs">
                      <label htmlFor="ecdlp-compute-ms" className="text-ink-muted">
                        Compute time in ms (optional, self-reported)
                      </label>
                      <span className="text-xs text-ink-muted">does not affect rank</span>
                    </div>
                    <input
                      id="ecdlp-compute-ms"
                      type="text"
                      inputMode="numeric"
                      maxLength={11}
                      value={manualComputeMs}
                      onChange={(e) => setManualComputeMs(e.target.value.replace(/[^\d]/g, ""))}
                      placeholder="e.g. 278"
                      autoComplete="off"
                      className="ledger-input w-full border-0 border-b border-ink/24 bg-paper-lift/55 px-2.5 py-2 font-mono text-xs text-ink placeholder:text-ink-muted/75 focus:border-oxblood focus:bg-paper-lift/95 focus:outline-none transition-colors"
                    />
                    {!manualComputeValid && (
                      <p className="px-2.5 text-xs text-crimson">
                        Enter a whole number of milliseconds between 0 and 31,536,000,000.
                      </p>
                    )}
                  </div>
                )}

                <div className="space-y-2">
                  <label className="inline-flex items-center gap-2 px-2.5 text-xs text-ink-muted cursor-pointer select-none">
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
                    <span>Dry-run against a custom test public key Q</span>
                  </label>

                  {useCustomTestKey && (
                    <div className="space-y-1">
                      <label htmlFor="ecdlp-test-pk" className="block px-2.5 text-xs text-ink-muted">
                        Test public key Q (
                        {curve.id === "ed25519"
                          ? "32B RFC 8032 compressed hex"
                          : curve.id === "ed448"
                            ? "57B RFC 8032 compressed hex"
                            : curve.id === "fourq"
                              ? "32B canonical FourQlib compressed hex"
                              : curve.id === "bls12-381"
                                ? "SEC 1 compressed 02/03 (49B), IETF 48B compressed, or uncompressed 04 (97B) hex"
                                : "SEC 1 compressed 02/03 or uncompressed 04 hex"}
                        )
                      </label>
                      <input
                        id="ecdlp-test-pk"
                        type="text"
                        maxLength={512}
                        value={customPubKeyHex}
                        onChange={(e) => setCustomPubKeyHex(e.target.value.slice(0, 512))}
                        placeholder={
                          curve.id === "ed25519"
                            ? "Paste 64-char Ed25519 public key hex…"
                            : curve.id === "ed448"
                              ? "Paste 114-char Ed448 public key hex…"
                              : curve.id === "fourq"
                                ? "Paste 64-char FourQ compressed public key hex…"
                                : "Paste compressed (02/03…) or uncompressed (04…) SEC 1 hex…"
                        }
                        autoComplete="off"
                        spellCheck={false}
                        className="ledger-input w-full border-0 border-b border-ink/24 bg-paper-lift/55 px-2.5 py-2 font-mono text-xs text-ink placeholder:text-ink-muted/75 focus:border-oxblood focus:bg-paper-lift/95 focus:outline-none transition-colors"
                      />
                      {!customPkHexCharsValid && (
                        <p className="px-2.5 text-xs text-crimson">
                          Hex characters only (0–9, a–f, optional 0x prefix).
                        </p>
                      )}
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={
                      checking ||
                      !handleValid ||
                      !bindingValid ||
                      cleanedSigLenBytes <= 0 ||
                      !sigHexCharsValid ||
                      (useCustomTestKey &&
                        (customPkTrimmed.length === 0 || !customPkHexCharsValid))
                    }
                    onClick={() => void handleCheck()}
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    <span>{checking ? "Checking…" : "Check locally"}</span>
                  </Button>

                  <Button
                    variant="primary"
                    size="sm"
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
                      "ledger-status animate-reveal border-l-2 px-3.5 py-2.5 text-xs flex items-start gap-2",
                      checkResult.valid
                        ? "border-moss/70 bg-moss/[0.05] text-ink"
                        : "border-crimson/70 bg-crimson/[0.05] text-crimson"
                    )}
                  >
                    {checkResult.valid ? (
                      <CheckCircle2 className="h-4 w-4 text-moss shrink-0 mt-0.5" />
                    ) : (
                      <AlertCircle className="h-4 w-4 text-crimson shrink-0 mt-0.5" />
                    )}
                    <div className="min-w-0 space-y-1">
                      <div className="font-medium">
                        {checkResult.valid
                          ? `Valid signature (${checkResult.engineLabel})`
                          : `Invalid signature (${checkResult.engineLabel})`}
                      </div>
                      <div className="font-mono text-[11px] text-ink-muted [overflow-wrap:anywhere]">
                        Public key Q:{" "}
                        <span className="text-ink">
                          {checkResult.publicKey.compressedHex}
                        </span>
                        {!matchesDailyChallengeKey && (
                          <span className="ml-1.5 text-ochre">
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

                {pendingSubmit && !isBrowserSolvableCurve && (
                  <div
                    data-testid="pending-receipt"
                    className="ledger-status animate-reveal border-l-2 border-ochre/75 bg-ochre/[0.07] px-3.5 py-2.5 text-xs space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="font-medium text-ochre inline-flex items-center gap-1.5">
                        <Clock className="h-3.5 w-3.5 shrink-0" />
                        <span>
                          Receipt #{pendingSubmit.receipt.id} · Pending offline validation
                        </span>
                      </div>
                      <div className="flex items-center gap-2.5">
                        <button
                          type="button"
                          onClick={() =>
                            copy(
                              "pending-receipt",
                              [
                                `ecdlp.live Pending Validation Receipt #${pendingSubmit.receipt.id}`,
                                `Curve: ${curve.displayName} (${curve.id}), round #${pendingSubmit.receipt.round} (${pendingSubmit.receipt.utcDate} UTC)`,
                                `Handle: ${pendingSubmit.receipt.handle}`,
                                ...(pendingSubmit.receipt.binding
                                  ? [`Binding: ${pendingSubmit.receipt.binding}`]
                                  : []),
                                `Locked elapsed: ${formatDurationMs(pendingSubmit.receipt.solveMs)} (${pendingSubmit.receipt.solveMs}ms)`,
                                `Locked UTC: ${new Date(pendingSubmit.receipt.verifiedAtMs).toISOString()}`,
                                `Signature SHA-256: ${pendingSubmit.receipt.signatureSha256}`,
                                `Status token: ${pendingSubmit.receipt.receiptToken}`,
                              ].join("\n")
                            )
                          }
                          className="editorial-link text-ink-secondary hover:text-oxblood cursor-pointer"
                        >
                          {copiedKey === "pending-receipt" ? "Copied receipt" : "Copy receipt"}
                        </button>
                        <button
                          type="button"
                          disabled={pollingReceipt}
                          onClick={() =>
                            void handlePollReceipt(pendingSubmit.receipt.receiptToken)
                          }
                          className="editorial-link text-ochre cursor-pointer"
                        >
                          {pollingReceipt ? "Checking…" : "Check status"}
                        </button>
                      </div>
                    </div>
                    <p className="text-ink-body leading-relaxed">
                      Signature verified by server. Elapsed time (
                      <strong className="font-semibold text-ink tabular">
                        {formatDurationMs(pendingSubmit.receipt.solveMs)}
                      </strong>
                      ) and timestamp (
                      <span className="font-mono text-ink">
                        {new Date(pendingSubmit.receipt.verifiedAtMs)
                          .toISOString()
                          .replace("T", " ")
                          .slice(0, 19)}{" "}
                        UTC
                      </span>
                      ) are locked. Submissions at <Pow2 exp={60} /> work or above undergo
                      independent offline verification before publishing; your placement is
                      preserved.
                    </p>
                    <div className="font-mono text-[11px] text-ink-muted">
                      Fingerprint: {pendingSubmit.receipt.signatureSha256.slice(0, 16)}
                    </div>
                    {receiptPoll && (
                      <div className="pt-1 border-t border-ochre/20 text-xs text-ink-secondary flex flex-wrap items-center gap-2">
                        <span>
                          Current status:{" "}
                          <strong className="text-ink">{receiptPoll.status}</strong>
                        </span>
                        {receiptPoll.status === "approved" && receiptPoll.canonicalPath && (
                          <Link
                            to={receiptPoll.canonicalPath}
                            className="inline-flex items-center gap-1 font-medium text-oxblood hover:underline"
                          >
                            <span>Open published proof</span>
                            <ArrowUpRight className="h-3.5 w-3.5" />
                          </Link>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {acceptedSubmit && !isBrowserSolvableCurve && (
                  <div className="ledger-status animate-reveal border-l-2 border-moss/75 bg-moss/[0.06] px-3.5 py-2.5 text-xs space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="font-medium text-moss">
                        Proof #{acceptedSubmit.submission.id} recorded · Daily Rank #
                        {acceptedSubmit.dailyRank}
                        {acceptedSubmit.isFirstBlood ? " · First solve today" : ""}
                      </div>
                      <Link
                        to={`/proof/${acceptedSubmit.submission.id}`}
                        className="inline-flex items-center gap-1 font-medium text-oxblood hover:underline"
                      >
                        <span>Open shareable proof card</span>
                        <ArrowUpRight className="h-3.5 w-3.5" />
                      </Link>
                    </div>
                    <div className="text-xs text-ink tabular">
                      Elapsed since drop: {formatDurationMs(acceptedSubmit.submission.solveMs)}
                    </div>
                  </div>
                )}

                {!isBrowserSolvableCurve && renderConflictNotice()}

                {submitError && !isBrowserSolvableCurve && (
                  <div
                    role="alert"
                    className="ledger-status border-l-2 border-crimson/70 bg-crimson/[0.05] px-3.5 py-2.5 text-xs text-crimson"
                  >
                    {submitError}
                  </div>
                )}
              </div>
            </div>
    );
  }
}
