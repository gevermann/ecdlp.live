import { useEffect, useState } from "react";
import { ChevronDown, ChevronUp, ExternalLink, Terminal } from "lucide-react";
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

const REPO_GIT_URL = "https://github.com/grittygrease/ecdlp.live.git";
const SOLVER_SOURCE_URL =
  "https://github.com/grittygrease/ecdlp.live/tree/main/crates/ecdlp-solver";
const RUSTUP_CMD = "curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh";
const INSTALL_CLI_CMD = `cargo install --git ${REPO_GIT_URL} --locked ecdlp-solver`;

/**
 * Compact collapsible shelf for installing and running the native Rust CLI solver.
 * Closed by default so per-curve pages keep focus on the daily key and results.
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
  const { copiedKey, copy } = useCopyFeedback();

  useEffect(() => {
    setOpen(false);
    setSourceOpen(false);
  }, [curveId, round]);

  const siteOrigin =
    typeof window !== "undefined" ? window.location.origin : "https://ecdlp.live";
  const effectiveHandle = handle.trim() || "your_handle";
  const solveCmd = `ecdlp-solver solve --curve ${curveId} --round ${round} --handle ${effectiveHandle} --submit ${siteOrigin}`;
  const sourceCmd = `git clone ${REPO_GIT_URL} && cd ecdlp.live\ncargo run --release -p ecdlp-solver -- solve --curve ${curveId} --round ${round} --handle ${effectiveHandle} --submit ${siteOrigin}`;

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
            Run Rust CLI solver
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
          <div className="rounded-[3px] border border-[#1B1414]/12 bg-[#FAF7F1] p-4 space-y-3.5">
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
                  className="h-8 w-40 rounded-[3px] border border-[#1B1414]/20 bg-[#F4EFE6] px-2.5 font-mono text-xs text-[#1B1414] focus:border-[#6D2222] outline-none"
                />
              </label>
            )}

            {/* Run solve command */}
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
                <span className="font-medium text-[#1B1414]">
                  Run solver for {displayName}
                </span>
                <button
                  type="button"
                  onClick={() => copy("solve-cli", solveCmd)}
                  className="editorial-link text-xs text-[#6D2222] cursor-pointer"
                >
                  {copiedKey === "solve-cli" ? "Copied" : "Copy"}
                </button>
              </div>
              <pre className="rounded-[2px] border border-[#1B1414]/10 bg-[#F4EFE6] px-3 py-2 font-mono text-[11.5px] text-[#1B1414] whitespace-pre-wrap break-all select-all">
                <code>{solveCmd}</code>
              </pre>
              <p className="text-[11.5px] text-[#6D5D57]">
                Verifies drand via BLS12-381 (RFC 9380), solves locally, signs per RFC 6979, and submits. Omit{" "}
                <code className="font-mono text-[#5E504C]">--submit {siteOrigin}</code>{" "}
                for a local dry run.
              </p>
            </div>

            {/* First-time installation */}
            <div className="pt-3 border-t border-[#1B1414]/10 space-y-3">
              <div className="text-xs font-medium text-[#5E504C]">First-time setup</div>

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
                    Install <code className="font-mono text-[#1B1414]">ecdlp-solver</code> once (~1 min compile)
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

              <div className="pt-1 flex flex-wrap items-center justify-between gap-2 text-xs text-[#5E504C]">
                <button
                  type="button"
                  onClick={() => setSourceOpen((v) => !v)}
                  className="editorial-link cursor-pointer"
                >
                  {sourceOpen ? "Hide source build" : "Or clone and build from source"}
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
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px] text-[#6D5D57]">
                    <span>Clone and run release build</span>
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
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
