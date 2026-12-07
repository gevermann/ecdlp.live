import { useEffect, useState } from "react";
import { ChevronDown, ChevronUp, Download, ExternalLink, Terminal } from "lucide-react";
import { cn } from "@/lib/format";
import { useCopyFeedback } from "@/lib/useCopyFeedback";
import type { CurveId } from "@worker/curves";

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
const RUSTUP_CMD = "curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh";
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
    label: "Linux (x86_64 static)",
    shortLabel: "Linux x64",
    archiveName: "ecdlp-solver-linux-x64.tar.gz",
  },
  {
    key: "linux-arm64",
    label: "Linux (ARM64 static)",
    shortLabel: "Linux arm64",
    archiveName: "ecdlp-solver-linux-arm64.tar.gz",
  },
  {
    key: "windows-x64",
    label: "Windows (x86_64)",
    shortLabel: "Windows x64",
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
 * Compact collapsible shelf for downloading a prebuilt native executable or building
 * `ecdlp-solver` from source. Closed by default so per-curve pages keep focus on the daily key.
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
  const effectiveHandle = handle.trim() || "your_handle";
  const solveArgs = `solve --curve ${curveId} --round ${round} --handle ${effectiveHandle} --submit ${siteOrigin}`;
  const oneLineCmd = platform.isWindows
    ? `Invoke-WebRequest "${downloadUrl}" -OutFile ecdlp-solver.zip; Expand-Archive -Force ecdlp-solver.zip .; .\\ecdlp-solver.exe ${solveArgs}`
    : `curl -fsSL ${downloadUrl} | tar -xz && ./ecdlp-solver ${solveArgs}`;
  const solveCmd = `ecdlp-solver ${solveArgs}`;
  const sourceCmd = `git clone ${REPO_GIT_URL} && cd ecdlp.live\ncargo run --release -p ecdlp-solver -- ${solveArgs}`;

  return (
    <div data-testid="rust-cli-panel">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center justify-between gap-3 py-3.5 text-left hover:text-[#6D2222] transition-colors cursor-pointer"
      >
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 min-w-0">
          <Terminal className="h-3.5 w-3.5 text-[#6D2222] shrink-0" />
          <span className="text-sm font-medium text-[#1B1414]">
            Download &amp; run native CLI solver
          </span>
          <span className="text-xs text-[#6D5D57]">
            prebuilt executables · no Rust required
          </span>
        </div>
        {open ? (
          <ChevronUp className="h-4 w-4 text-[#6D5D57] shrink-0" />
        ) : (
          <ChevronDown className="h-4 w-4 text-[#6D5D57] shrink-0" />
        )}
      </button>

      {open && (
        <div className="animate-reveal pb-4 space-y-4">
          <div className="rounded-[3px] border border-[#1B1414]/12 bg-[#FAF7F1] p-4 space-y-4">
            {showHandleInput && (
              <label className="inline-flex items-center gap-2 text-xs text-[#5E504C]">
                <span>Handle</span>
                <input
                  type="text"
                  maxLength={15}
                  pattern="[A-Za-z0-9_]{1,15}"
                  value={handle}
                  onChange={(e) => onHandleChange(e.target.value)}
                  placeholder="your_handle"
                  spellCheck={false}
                  className="h-8 w-40 rounded-[3px] border border-[#1B1414]/20 bg-[#F4EFE6] px-2.5 text-xs text-[#1B1414] focus:border-[#6D2222] outline-none"
                />
              </label>
            )}

            {/* 1. Direct prebuilt executable download (no Rust toolchain needed) */}
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
                <span className="font-medium text-[#1B1414]">
                  Prebuilt executable ({platform.label})
                </span>
                <div className="flex flex-wrap items-center gap-3">
                  <a
                    href={CHECKSUMS_URL}
                    target="_blank"
                    rel="noreferrer"
                    className="editorial-link text-[11.5px] text-[#5E504C]"
                  >
                    SHA256SUMS.txt
                  </a>
                  <a
                    href={RELEASES_LATEST_URL}
                    target="_blank"
                    rel="noreferrer"
                    className="editorial-link inline-flex items-center gap-1 text-[11.5px] text-[#5E504C]"
                  >
                    <span>All releases &amp; SLSA provenance</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              </div>

              {/* Platform switcher */}
              <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Target platform">
                {PLATFORMS.map((p) => {
                  const active = p.key === platform.key;
                  return (
                    <button
                      key={p.key}
                      type="button"
                      onClick={() => setPlatformKey(p.key)}
                      className={cn(
                        "rounded-[2px] border px-2 py-1 font-mono text-[11px] transition-colors cursor-pointer",
                        active
                          ? "border-[#6D2222]/50 bg-[#6D2222]/10 text-[#6D2222] font-medium"
                          : "border-[#1B1414]/15 bg-[#F4EFE6]/70 text-[#524541] hover:border-[#1B1414]/35 hover:text-[#1B1414]"
                      )}
                    >
                      {p.shortLabel}
                    </button>
                  );
                })}
              </div>

              {/* Primary direct download action */}
              <div className="flex flex-wrap items-center gap-3 pt-0.5">
                <a
                  href={downloadUrl}
                  className="inline-flex items-center gap-1.5 rounded-[3px] border border-[#6D2222] bg-[#6D2222] px-3 py-1.5 text-xs font-medium text-[#FAF7F1] hover:bg-[#571A1A] transition-colors"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Download {platform.archiveName}</span>
                </a>
                {platform.isMac && (
                  <span className="text-[11px] text-[#6D5D57]">
                    Browser download? Run{" "}
                    <code className="font-mono text-[#1B1414]">
                      xattr -d com.apple.quarantine ./ecdlp-solver
                    </code>{" "}
                    once.
                  </span>
                )}
              </div>

              {/* One-line download, extract & run for selected platform */}
              <div className="space-y-1 pt-1">
                <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
                  <span className="text-[#5E504C]">
                    Or download, extract, and solve {displayName} in one line
                  </span>
                  <button
                    type="button"
                    onClick={() => copy("oneline-cli", oneLineCmd)}
                    className="editorial-link text-xs text-[#6D2222] cursor-pointer"
                  >
                    {copiedKey === "oneline-cli" ? "Copied" : "Copy"}
                  </button>
                </div>
                <pre className="rounded-[2px] border border-[#1B1414]/10 bg-[#F4EFE6] px-3 py-2 font-mono text-[11px] text-[#1B1414] whitespace-pre-wrap break-all select-all">
                  <code>{oneLineCmd}</code>
                </pre>
                <p className="text-[11.5px] text-[#6D5D57]">
                  Verifies drand via BLS12-381 (RFC 9380), solves locally across all CPU cores, signs per RFC 6979, and submits. Omit{" "}
                  <code className="font-mono text-[#5E504C]">--submit {siteOrigin}</code>{" "}
                  for a local dry run.
                </p>
              </div>
            </div>

            {/* 2. Collapsible source build (Rust / cargo) */}
            <div className="pt-3 border-t border-[#1B1414]/10 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#5E504C]">
                <button
                  type="button"
                  onClick={() => setSourceOpen((v) => !v)}
                  className="editorial-link cursor-pointer"
                >
                  {sourceOpen
                    ? "Hide build-from-source instructions"
                    : "Prefer to compile from source? (Rust / cargo)"}
                </button>
                <a
                  href={SOLVER_SOURCE_URL}
                  target="_blank"
                  rel="noreferrer"
                  className="editorial-link inline-flex items-center gap-1 text-[#5E504C]"
                >
                  <span>crates/ecdlp-solver</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>

              {sourceOpen && (
                <div className="space-y-3 pt-1">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
                      <span className="text-[#5E504C]">
                        Install Rust (skip if <code className="font-mono text-[#1B1414]">cargo</code> is installed)
                      </span>
                      <div className="flex items-center gap-3">
                        <a
                          href="https://rustup.rs"
                          target="_blank"
                          rel="noreferrer"
                          className="editorial-link inline-flex items-center gap-1 text-[#5E504C]"
                        >
                          <span>rustup.rs</span>
                          <ExternalLink className="h-3 w-3" />
                        </a>
                        <button
                          type="button"
                          onClick={() => copy("rustup", RUSTUP_CMD)}
                          className="editorial-link text-[#6D2222] cursor-pointer"
                        >
                          {copiedKey === "rustup" ? "Copied" : "Copy"}
                        </button>
                      </div>
                    </div>
                    <pre className="rounded-[2px] border border-[#1B1414]/10 bg-[#F4EFE6] px-3 py-1.5 font-mono text-[11px] text-[#1B1414] whitespace-pre-wrap break-all select-all">
                      <code>{RUSTUP_CMD}</code>
                    </pre>
                  </div>

                  <div className="space-y-1">
                    <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
                      <span className="text-[#5E504C]">
                        Install <code className="font-mono text-[#1B1414]">ecdlp-solver</code> via Cargo (~1 min compile)
                      </span>
                      <button
                        type="button"
                        onClick={() => copy("install-cli", INSTALL_CLI_CMD)}
                        className="editorial-link text-[#6D2222] cursor-pointer"
                      >
                        {copiedKey === "install-cli" ? "Copied" : "Copy"}
                      </button>
                    </div>
                    <pre className="rounded-[2px] border border-[#1B1414]/10 bg-[#F4EFE6] px-3 py-1.5 font-mono text-[11px] text-[#1B1414] whitespace-pre-wrap break-all select-all">
                      <code>{INSTALL_CLI_CMD}</code>
                    </pre>
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-xs text-[#5E504C]">
                      <span>Run installed CLI</span>
                      <button
                        type="button"
                        onClick={() => copy("solve-cli", solveCmd)}
                        className="editorial-link text-[#6D2222] cursor-pointer"
                      >
                        {copiedKey === "solve-cli" ? "Copied" : "Copy"}
                      </button>
                    </div>
                    <pre className="rounded-[2px] border border-[#1B1414]/10 bg-[#F4EFE6] px-3 py-1.5 font-mono text-[11px] text-[#1B1414] whitespace-pre-wrap break-all select-all">
                      <code>{solveCmd}</code>
                    </pre>
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-xs text-[#5E504C]">
                      <span>Or clone and run release build</span>
                      <button
                        type="button"
                        onClick={() => copy("source-cli", sourceCmd)}
                        className="editorial-link text-[#6D2222] cursor-pointer"
                      >
                        {copiedKey === "source-cli" ? "Copied" : "Copy"}
                      </button>
                    </div>
                    <pre className="rounded-[2px] border border-[#1B1414]/10 bg-[#F4EFE6] px-3 py-1.5 font-mono text-[11px] text-[#1B1414] whitespace-pre-wrap break-all select-all">
                      <code>{sourceCmd}</code>
                    </pre>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
