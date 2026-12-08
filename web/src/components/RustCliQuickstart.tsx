import { useEffect, useState } from "react";
import { Check, ChevronDown, ChevronUp, Copy, Download, ExternalLink, Terminal } from "lucide-react";
import { cn } from "@/lib/format";
import { useCopyFeedback } from "@/lib/useCopyFeedback";
import { validateHandle, type CurveId } from "@worker/curves";

interface RustCliQuickstartProps {
  curveId: CurveId;
  displayName: string;
  round: number;
  handle: string;
  onHandleChange: (next: string) => void;
  showHandleInput: boolean;
}

type PlatformKey =
  | "darwin-arm64"
  | "darwin-x64"
  | "linux-x64"
  | "linux-arm64"
  | "windows-x64";

interface PlatformSpec {
  key: PlatformKey;
  label: string;
  shortLabel: string;
  archiveName: string;
  isWindows?: boolean;
  isMac?: boolean;
}

const REPO_URL = "https://github.com/grittygrease/ecdlp.live";
const REPO_GIT_URL = `${REPO_URL}.git`;
const RELEASES_LATEST_URL = `${REPO_URL}/releases/latest`;
const RELEASES_DOWNLOAD_BASE = `${RELEASES_LATEST_URL}/download`;
const CHECKSUMS_URL = `${RELEASES_DOWNLOAD_BASE}/SHA256SUMS.txt`;
const SOLVER_SOURCE_URL = `${REPO_URL}/tree/main/crates/ecdlp-solver`;
const INSTALL_CLI_CMD = `cargo install --git ${REPO_GIT_URL} --locked ecdlp-solver`;

const PLATFORMS: readonly PlatformSpec[] = [
  {
    key: "darwin-arm64",
    label: "macOS (Apple Silicon)",
    shortLabel: "macOS arm64",
    archiveName: "ecdlp-solver-darwin-arm64.tar.gz",
    isMac: true,
  },
  {
    key: "darwin-x64",
    label: "macOS (Intel)",
    shortLabel: "macOS x64",
    archiveName: "ecdlp-solver-darwin-x64.tar.gz",
    isMac: true,
  },
  {
    key: "linux-x64",
    label: "Linux (x86_64)",
    shortLabel: "Linux x64",
    archiveName: "ecdlp-solver-linux-x64.tar.gz",
  },
  {
    key: "linux-arm64",
    label: "Linux (ARM64)",
    shortLabel: "Linux arm64",
    archiveName: "ecdlp-solver-linux-arm64.tar.gz",
  },
  {
    key: "windows-x64",
    label: "Windows (x86_64)",
    shortLabel: "Windows",
    archiveName: "ecdlp-solver-windows-x64.zip",
    isWindows: true,
  },
];

function detectDefaultPlatform(): PlatformKey {
  if (typeof navigator === "undefined") return "darwin-arm64";
  const ua = (navigator.userAgent || "").toLowerCase();
  const plat = (
    (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData
      ?.platform ||
    navigator.platform ||
    ""
  ).toLowerCase();

  if (plat.includes("win") || ua.includes("windows")) return "windows-x64";
  if (plat.includes("linux") || ua.includes("linux")) {
    return ua.includes("aarch64") || ua.includes("arm64") ? "linux-arm64" : "linux-x64";
  }
  return "darwin-arm64";
}

/**
 * Ergonomic open-paper collapsible shelf for running the native multi-core CLI solver.
 * Closed by default so per-curve pages keep focus on the public key and proofs.
 */
export function RustCliQuickstart({
  curveId,
  displayName,
  round,
  handle,
  onHandleChange,
  showHandleInput,
}: RustCliQuickstartProps) {
  const [open, setOpen] = useState(false);
  const [sourceOpen, setSourceOpen] = useState(false);
  const [platformKey, setPlatformKey] = useState<PlatformKey>(() => detectDefaultPlatform());
  const { copiedKey, copy } = useCopyFeedback();

  useEffect(() => {
    setOpen(false);
    setSourceOpen(false);
  }, [curveId, round]);

  const platform = PLATFORMS.find((p) => p.key === platformKey) ?? PLATFORMS[0];
  const downloadUrl = `${RELEASES_DOWNLOAD_BASE}/${platform.archiveName}`;
  const siteOrigin =
    typeof window !== "undefined" ? window.location.origin : "https://ecdlp.live";
  const trimmedHandle = handle.trim();
  const handleValid = validateHandle(trimmedHandle);
  // Strictly constrain shell interpolation to valid [A-Za-z0-9_]{1,15} handles
  const effectiveHandle = handleValid ? trimmedHandle : "your_handle";
  const solveArgs = `solve --curve ${curveId} --round ${round} --handle ${effectiveHandle} --submit ${siteOrigin}`;

  const twoLineCmd = platform.isWindows
    ? `Invoke-WebRequest "${downloadUrl}" \`\n  -OutFile ecdlp-solver.zip\nExpand-Archive -Force ecdlp-solver.zip .\n.\\ecdlp-solver.exe ${solveArgs}`
    : `curl -fsSL ${downloadUrl} \\\n  | tar -xz\n./ecdlp-solver ${solveArgs}`;

  const cargoBuildCmd = `${INSTALL_CLI_CMD}\necdlp-solver ${solveArgs}`;

  return (
    <div data-testid="rust-cli-panel">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center justify-between gap-3 py-3.5 text-left hover:text-oxblood transition-colors cursor-pointer"
      >
        <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 min-w-0">
          <Terminal className="h-3.5 w-3.5 text-ink-muted shrink-0 self-center" />
          <span className="text-sm font-medium text-ink">
            Run native CLI solver
          </span>
          <span className="font-editorial italic text-xs text-ink-muted">
            multi-core prebuilt binaries for macOS, Linux, and Windows
          </span>
        </div>
        {open ? (
          <ChevronUp className="h-4 w-4 text-ink-faint shrink-0" />
        ) : (
          <ChevronDown className="h-4 w-4 text-ink-faint shrink-0" />
        )}
      </button>

      {open && (
        <div className="animate-reveal pb-5 pt-1">
          <div className="border-l-2 border-ink/18 pl-4 space-y-4">
            {/* Platform underline switcher + optional inline handle */}
            <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2.5 border-b border-ink/10 pb-2">
              <div
                className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs"
                role="tablist"
                aria-label="Target platform"
              >
                {PLATFORMS.map((p) => {
                  const active = p.key === platform.key;
                  return (
                    <button
                      key={p.key}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setPlatformKey(p.key)}
                      className={cn(
                        "pb-1.5 -mb-[9px] border-b-2 transition-colors cursor-pointer whitespace-nowrap",
                        active
                          ? "border-oxblood text-ink font-semibold"
                          : "border-transparent text-ink-muted hover:text-ink"
                      )}
                    >
                      {p.shortLabel}
                    </button>
                  );
                })}
              </div>

              {showHandleInput && (
                <label className="inline-flex items-center gap-2 text-xs text-ink-muted">
                  <span>Handle</span>
                  <input
                    type="text"
                    maxLength={15}
                    pattern="[A-Za-z0-9_]{1,15}"
                    value={handle}
                    onChange={(e) => onHandleChange(e.target.value)}
                    placeholder="your_handle"
                    autoComplete="off"
                    spellCheck={false}
                    className="h-7 w-36 rounded-[2px] border border-ink/20 bg-paper-lift px-2 font-mono text-[11.5px] text-ink focus:border-oxblood outline-none"
                  />
                </label>
              )}
            </div>

            {showHandleInput && trimmedHandle.length > 0 && !handleValid && (
              <p className="text-xs text-crimson">
                1 to 15 ASCII letters, digits, or underscores only.
              </p>
            )}

            {/* Primary 2-line terminal snippet */}
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
                <span className="text-ink-secondary">
                  Run in your terminal ({platform.label}) to download and solve {displayName}
                </span>
                <button
                  type="button"
                  onClick={() => copy("oneline-cli", twoLineCmd)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-oxblood hover:underline underline-offset-2 cursor-pointer"
                >
                  {copiedKey === "oneline-cli" ? (
                    <>
                      <Check className="h-3 w-3 text-moss" />
                      <span className="text-moss">Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" />
                      <span>Copy command</span>
                    </>
                  )}
                </button>
              </div>

              <div className="overflow-x-auto border-y border-ink/12 bg-paper-lift/65 px-3 py-2.5">
                <pre className="font-mono text-[11px] leading-[1.7] text-ink whitespace-pre select-all">
                  <code>{twoLineCmd}</code>
                </pre>
              </div>

              <p className="text-xs text-ink-muted leading-relaxed">
                Uses every CPU core, verifies today&apos;s drand beacon locally, and submits your
                proof. Omit{" "}
                <code className="font-mono text-[11px] text-ink-secondary">--submit {siteOrigin}</code>{" "}
                for a local dry run.
              </p>
            </div>

            {/* Quiet direct download + verification links */}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-ink-muted">
              <a
                href={downloadUrl}
                className="inline-flex items-center gap-1 font-medium text-ink hover:text-oxblood transition-colors"
              >
                <Download className="h-3.5 w-3.5 text-oxblood" />
                <span>Download {platform.archiveName}</span>
              </a>
              <a
                href={CHECKSUMS_URL}
                target="_blank"
                rel="noreferrer"
                className="editorial-link text-ink-secondary hover:text-oxblood"
              >
                SHA256SUMS.txt
              </a>
              <a
                href={RELEASES_LATEST_URL}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-ink-secondary hover:text-oxblood hover:underline"
              >
                <span>All releases</span>
                <ExternalLink className="h-3 w-3" />
              </a>
              <button
                type="button"
                onClick={() => setSourceOpen((v) => !v)}
                className="editorial-link text-ink-secondary hover:text-oxblood cursor-pointer"
              >
                {sourceOpen ? "Hide Cargo build" : "Build from source"}
              </button>
            </div>

            {platform.isMac && (
              <p className="text-[11px] text-ink-faint">
                Downloaded via browser instead of curl? Clear macOS Gatekeeper once with{" "}
                <code className="font-mono text-ink-secondary">
                  xattr -d com.apple.quarantine ./ecdlp-solver
                </code>
                .
              </p>
            )}

            {/* Single compact Cargo snippet (replaces 4 nested code blocks) */}
            {sourceOpen && (
              <div className="animate-reveal space-y-1.5 pt-2 border-t border-ink/10">
                <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
                  <span className="text-ink-secondary">
                    Compile with Cargo (requires{" "}
                    <a
                      href="https://rustup.rs"
                      target="_blank"
                      rel="noreferrer"
                      className="editorial-link text-ink hover:text-oxblood"
                    >
                      Rust
                    </a>
                    ) or read{" "}
                    <a
                      href={SOLVER_SOURCE_URL}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-0.5 text-ink hover:text-oxblood hover:underline"
                    >
                      <span>solver source</span>
                      <ExternalLink className="h-2.5 w-2.5" />
                    </a>
                  </span>
                  <button
                    type="button"
                    onClick={() => copy("cargo-cli", cargoBuildCmd)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-oxblood hover:underline underline-offset-2 cursor-pointer"
                  >
                    {copiedKey === "cargo-cli" ? (
                      <>
                        <Check className="h-3 w-3 text-moss" />
                        <span className="text-moss">Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                </div>
                <div className="overflow-x-auto border-y border-ink/12 bg-paper-lift/65 px-3 py-2.5">
                  <pre className="font-mono text-[11px] leading-[1.7] text-ink whitespace-pre select-all">
                    <code>{cargoBuildCmd}</code>
                  </pre>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
