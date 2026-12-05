import {
  BookOpen,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  ExternalLink,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn, middleTruncate } from "@/lib/format";
import type { BrowserBeaconVerification } from "@/lib/crypto";

interface TelemetryHeaderProps {
  activePage: "arena" | "curve" | "architecture" | "admin";
  onNavigate: (page: "arena" | "architecture") => void;
  round: number | null;
  randomnessHex: string | null;
  beaconCheck: BrowserBeaconVerification | null;
  verifyingBeacon: boolean;
  onReverifyBeacon: () => void;
  onOpenProtocol: () => void;
}

export function TelemetryHeader({
  activePage,
  onNavigate,
  round,
  randomnessHex,
  beaconCheck,
  verifyingBeacon,
  onReverifyBeacon,
  onOpenProtocol,
}: TelemetryHeaderProps) {
  const isArenaSection = activePage === "arena" || activePage === "curve";

  return (
    <header className="border-b border-[#232B27] bg-[#070809]">
      <div className="mx-auto flex min-h-[56px] max-w-[1360px] flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2 sm:px-6 lg:h-14 lg:flex-nowrap lg:py-0 lg:px-8">
        {/* Brand lockup + Primary Navigation + Live drand status */}
        <div className="flex items-center gap-3 min-w-0">
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              onNavigate("arena");
            }}
            className="flex items-center gap-2 text-[#EEF2ED] hover:opacity-90 shrink-0"
          >
            <svg
              width="24"
              height="24"
              viewBox="0 0 32 32"
              aria-hidden="true"
              className="shrink-0"
            >
              <rect
                x="1"
                y="1"
                width="30"
                height="30"
                rx="3"
                fill="#0D100F"
                stroke="#36423C"
                strokeWidth="1.5"
              />
              <path
                d="M7 23 C10 10, 15 10, 16 16 C17 22, 22 22, 25 9"
                fill="none"
                stroke="#B8FF00"
                strokeWidth="2.2"
                strokeLinecap="square"
              />
              <circle cx="16" cy="16" r="2.2" fill="#B8FF00" />
            </svg>
            <span className="font-mono text-[15px] font-semibold tracking-[-0.02em] whitespace-nowrap">
              ecdlp<span className="text-[#B8FF00]">.live</span>
            </span>
          </a>

          <nav
            aria-label="Primary pages"
            className="inline-flex rounded-[4px] border border-[#232B27] bg-[#0D100F] p-0.5 shrink-0"
          >
            <a
              href="/"
              onClick={(e) => {
                e.preventDefault();
                onNavigate("arena");
              }}
              aria-current={isArenaSection ? "page" : undefined}
              className={cn(
                "px-2.5 py-1 text-xs font-medium rounded-[2px] whitespace-nowrap",
                isArenaSection
                  ? "bg-[#1A221E] text-[#EEF2ED]"
                  : "text-[#9CA9A0] hover:text-[#EEF2ED]"
              )}
            >
              Arena
            </a>
            <a
              href="/architecture"
              onClick={(e) => {
                e.preventDefault();
                onNavigate("architecture");
              }}
              aria-current={activePage === "architecture" ? "page" : undefined}
              className={cn(
                "px-2.5 py-1 text-xs font-medium rounded-[2px] whitespace-nowrap",
                activePage === "architecture"
                  ? "bg-[#1A221E] text-[#B8FF00]"
                  : "text-[#9CA9A0] hover:text-[#EEF2ED]"
              )}
            >
              Design &amp; ECDLP
            </a>
          </nav>

          <span className="hidden md:inline-block h-4 w-px bg-[#232B27] shrink-0" />

          {/* Live drand BLS12-381 browser verification status */}
          <div className="hidden sm:flex items-center gap-2 min-w-0">
            {verifyingBeacon ? (
              <span className="inline-flex items-center gap-1.5 rounded-[2px] border border-[#F5A623]/40 bg-[#F5A623]/10 px-2 py-0.5 font-mono text-[11px] text-[#F5A623] whitespace-nowrap shrink-0">
                <RefreshCw className="h-3 w-3 animate-spin" />
                Verifying drand…
              </span>
            ) : beaconCheck?.verified ? (
              <span
                title={`Verified in browser via BLS12-381 pairing (${beaconCheck.source}, ${beaconCheck.verifyMs}ms). Randomness: ${randomnessHex ?? ""}`}
                className="inline-flex items-center gap-1.5 rounded-[2px] border border-[#B8FF00]/40 bg-[#B8FF00]/10 px-2 py-0.5 font-mono text-[11px] text-[#B8FF00] whitespace-nowrap shrink-0"
              >
                <CheckCircle2 className="h-3 w-3 shrink-0" />
                DRAND VERIFIED
                <span className="hidden lg:inline text-[#9CA9A0] tabular">
                  · {beaconCheck.verifyMs}ms
                </span>
              </span>
            ) : (
              <button
                type="button"
                onClick={onReverifyBeacon}
                className="pressable inline-flex items-center gap-1.5 rounded-[2px] border border-[#FF3B3B]/50 bg-[#FF3B3B]/10 px-2 py-0.5 font-mono text-[11px] text-[#FF6B6B] whitespace-nowrap shrink-0 cursor-pointer"
              >
                <AlertTriangle className="h-3 w-3 shrink-0" />
                Beacon unverified · Retry
              </button>
            )}

            {round !== null && (
              <span
                title={randomnessHex ? `drand quicknet randomness: ${randomnessHex}` : undefined}
                className="hidden lg:inline-flex items-center gap-1.5 font-mono text-xs text-[#9CA9A0] tabular whitespace-nowrap truncate"
              >
                <span>round</span>
                <span className="text-[#EEF2ED]">#{round}</span>
                {randomnessHex && (
                  <span className="hidden xl:inline text-[#69776E]">
                    ({middleTruncate(randomnessHex, 6, 4)})
                  </span>
                )}
              </span>
            )}
          </div>
        </div>

        {/* Right utility actions */}
        <div className="flex items-center gap-2 shrink-0">
          <Button variant="secondary" size="sm" onClick={onOpenProtocol}>
            <BookOpen className="h-3.5 w-3.5" />
            <span>Protocol</span>
          </Button>

          <a
            href="https://github.com/grittygrease/ecdlp.live"
            target="_blank"
            rel="noreferrer"
            className="pressable inline-flex h-8 items-center gap-1.5 rounded-[4px] border border-[#232B27] bg-[#0D100F] px-2.5 text-xs font-medium text-[#9CA9A0] hover:border-[#36423C] hover:text-[#EEF2ED] whitespace-nowrap shrink-0"
          >
            <span>Source</span>
            <ExternalLink className="h-3 w-3" />
          </a>
        </div>
      </div>
    </header>
  );
}
