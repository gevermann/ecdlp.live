import { useEffect, useRef, useState, type DragEvent } from "react";
import { Check, ChevronDown, ChevronUp, ShieldCheck, ShieldX, Upload, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/format";
import type { OfflineBundleVerificationReport } from "@/lib/offlineBundleVerify";

interface OfflineBundleVerifierProps {
  defaultOpen?: boolean;
}

export function OfflineBundleVerifier({ defaultOpen = false }: OfflineBundleVerifierProps) {
  const [open, setOpen] = useState(defaultOpen);
  const [rawJson, setRawJson] = useState("");
  const [verifying, setVerifying] = useState(false);
  const [report, setReport] = useState<OfflineBundleVerificationReport | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (defaultOpen) setOpen(true);
  }, [defaultOpen]);

  async function runVerification(inputText: string) {
    setFileError(null);
    setVerifying(true);
    try {
      const { verifyOfflineBundleJson } = await import("@/lib/offlineBundleVerify");
      const result = await verifyOfflineBundleJson(inputText);
      setReport(result);
    } catch (err) {
      setFileError(err instanceof Error ? err.message : "Unexpected verifier error");
    } finally {
      setVerifying(false);
    }
  }

  async function handleLoadSample() {
    setFileError(null);
    setVerifying(true);
    try {
      const { SAMPLE_OFFLINE_BUNDLE_JSON, verifyOfflineBundleJson } = await import(
        "@/lib/offlineBundleVerify"
      );
      setRawJson(SAMPLE_OFFLINE_BUNDLE_JSON);
      const result = await verifyOfflineBundleJson(SAMPLE_OFFLINE_BUNDLE_JSON);
      setReport(result);
    } catch (err) {
      setFileError(err instanceof Error ? err.message : "Could not load sample bundle");
    } finally {
      setVerifying(false);
    }
  }

  async function readFile(file: File) {
    setFileError(null);
    if (file.size > 512 * 1024) {
      setFileError("Bundle file exceeds 512 KB limit.");
      return;
    }
    try {
      const text = await file.text();
      setRawJson(text);
      await runVerification(text);
    } catch {
      setFileError("Could not read the selected file.");
    }
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDragActive(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void readFile(file);
    }
  }

  return (
    <div
      id="verify-bundle"
      data-testid="offline-bundle-verifier"
      className="border-y border-ink/12 scroll-mt-20"
    >
      <button
        type="button"
        data-testid="offline-bundle-verifier-toggle"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="group w-full flex items-center justify-between gap-4 py-3 text-left transition-colors hover:bg-linen/40 px-2.5 -mx-2.5 sm:px-3 sm:-mx-3 cursor-pointer"
      >
        <span className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 min-w-0">
          <span className="font-editorial italic text-[14.5px] text-ink group-hover:text-oxblood transition-colors shrink-0">
            Verify offline bundle
          </span>
          <span className="text-xs text-ink-muted">
            · Zero network · runs 100% locally in your browser
          </span>
        </span>
        <span className="inline-flex items-center gap-1.5 text-xs text-ink-muted group-hover:text-oxblood transition-colors shrink-0">
          <span>{open ? "Hide" : "Open verifier"}</span>
          {open ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
        </span>
      </button>

      {open && (
        <div
          data-testid="offline-bundle-verifier-panel"
          className="animate-reveal pb-4 pt-2 space-y-3.5"
        >
          <p className="max-w-[68ch] text-xs leading-relaxed text-ink-body">
            Checks the <code className="font-mono text-[11.5px] text-ink">drand quicknet</code>{" "}
            BLS12-381 pairing signature, RFC 9380{" "}
            <code className="font-mono text-[11.5px] text-ink">hash_to_curve</code> key derivation,
            handle-bound message, and strict ECDSA, EdDSA, or SchnorrQ signature directly in memory.
            Accepts full published bundles, Vault bundles, and minimal bilateral NDA bundles with
            zero HTTP requests.
          </p>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-3">
              <input
                ref={fileInputRef}
                id="offline-bundle-file"
                name="offlineBundleFile"
                type="file"
                accept=".json,application/json"
                className="sr-only"
                aria-label="Upload offline proof bundle JSON file"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void readFile(file);
                  e.target.value = "";
                }}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 text-ink-secondary hover:text-oxblood transition-colors cursor-pointer"
              >
                <Upload className="h-3.5 w-3.5 shrink-0" />
                <span className="editorial-link">Upload .json file</span>
              </button>
              <button
                type="button"
                data-testid="offline-bundle-load-sample"
                onClick={() => void handleLoadSample()}
                disabled={verifying}
                className="editorial-link text-oxblood cursor-pointer disabled:opacity-50"
              >
                Load verified sample (Proof #2407)
              </button>
              {rawJson.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setRawJson("");
                    setReport(null);
                    setFileError(null);
                  }}
                  className="text-ink-muted hover:text-ink transition-colors cursor-pointer"
                >
                  Clear
                </button>
              )}
            </div>
            <span className="font-mono text-[11px] text-ink-muted">
              0 network requests
            </span>
          </div>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={handleDrop}
            className={cn(
              "transition-colors",
              dragActive && "ring-1 ring-oxblood/50 bg-oxblood/[0.03]"
            )}
          >
            <textarea
              id="offline-bundle-json"
              name="offlineBundleJson"
              data-testid="offline-bundle-textarea"
              value={rawJson}
              onChange={(e) => {
                setRawJson(e.target.value);
                setFileError(null);
              }}
              rows={8}
              spellCheck={false}
              placeholder='Paste an ecdlp.live proof bundle JSON (or drop a .json file here)…'
              aria-label="Offline proof bundle JSON"
              className="w-full border border-ink/16 bg-paper-lift/80 px-3 py-2.5 font-mono text-[11.5px] leading-[1.55] text-ink placeholder:text-ink-muted/75 focus:border-oxblood/60 focus:outline-none resize-y"
            />
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Button
              type="button"
              variant="primary"
              size="sm"
              data-testid="offline-bundle-verify-btn"
              disabled={verifying || rawJson.trim().length === 0}
              onClick={() => void runVerification(rawJson)}
            >
              {verifying ? "Verifying locally…" : "Verify bundle offline"}
            </Button>
            <span className="text-[11.5px] text-ink-muted">
              Works identically with Wi-Fi disabled or inside an air-gapped browser tab.
            </span>
          </div>

          {fileError && (
            <div
              role="alert"
              className="border-l-[2.5px] border-crimson bg-crimson/[0.06] px-3.5 py-2.5 text-xs text-crimson"
            >
              {fileError}
            </div>
          )}

          {report && (
            <div
              data-testid="offline-bundle-result"
              data-valid={report.valid ? "true" : "false"}
              className={cn(
                "border-l-[2.5px] px-3.5 py-3 space-y-3",
                report.valid
                  ? report.isProductionCanary
                    ? "border-crimson bg-crimson/[0.06]"
                    : "border-moss bg-moss/[0.06]"
                  : "border-crimson bg-crimson/[0.06]"
              )}
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  {report.valid ? (
                    <ShieldCheck
                      className={cn(
                        "h-4 w-4 shrink-0",
                        report.isProductionCanary ? "text-crimson" : "text-moss"
                      )}
                    />
                  ) : (
                    <ShieldX className="h-4 w-4 shrink-0 text-crimson" />
                  )}
                  <span
                    className={cn(
                      "text-xs font-semibold",
                      report.valid
                        ? report.isProductionCanary
                          ? "text-crimson"
                          : "text-moss"
                        : "text-crimson"
                    )}
                  >
                    {report.valid
                      ? report.isProductionCanary
                        ? "Verified offline · Production canary breach"
                        : "Verified offline"
                      : "Verification failed"}
                  </span>
                </div>
                <span className="font-mono text-[11px] text-ink-muted tabular">
                  {report.elapsedMs}ms · 0 network requests
                </span>
              </div>

              <p className="text-xs leading-relaxed text-ink-body">{report.summary}</p>

              {(report.curveName || report.handle || report.round) && (
                <dl className="grid grid-cols-2 sm:grid-cols-4 gap-x-4 gap-y-2 border-y border-ink/10 py-2 text-[11.5px]">
                  {report.curveName && (
                    <div className="min-w-0">
                      <dt className="text-[10.5px] text-ink-muted">Target</dt>
                      <dd className="font-mono text-ink truncate">
                        {report.vaultName ? `${report.vaultName}` : report.curveName}
                      </dd>
                    </div>
                  )}
                  {report.round !== null && (
                    <div className="min-w-0">
                      <dt className="text-[10.5px] text-ink-muted">drand anchor</dt>
                      <dd className="font-mono text-ink tabular">
                        #{report.round} ({report.utcDate})
                      </dd>
                    </div>
                  )}
                  {report.handle && (
                    <div className="min-w-0">
                      <dt className="text-[10.5px] text-ink-muted">Handle</dt>
                      <dd className="font-mono text-ink truncate">{report.handle}</dd>
                    </div>
                  )}
                  <div className="min-w-0">
                    <dt className="text-[10.5px] text-ink-muted">Bundle mode</dt>
                    <dd className="font-mono text-ink">
                      {report.isMinimalBilateral ? "Minimal bilateral" : "Full export"}
                    </dd>
                  </div>
                </dl>
              )}

              <ul className="divide-y divide-ink/8 text-xs">
                {report.checks.map((step) => (
                  <li key={step.id} className="py-1.5 flex items-start gap-2">
                    {step.ok ? (
                      <Check className="h-3.5 w-3.5 text-moss shrink-0 mt-0.5" />
                    ) : (
                      <X className="h-3.5 w-3.5 text-crimson shrink-0 mt-0.5" />
                    )}
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="font-medium text-ink">{step.label}</div>
                      <div className="font-mono text-[11px] text-ink-subtle [overflow-wrap:anywhere]">
                        {step.detail}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
