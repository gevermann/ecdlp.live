import { cn } from "@/lib/format";

interface FooterProps {
  wide?: boolean;
  onOpenHowItWorks?: () => void;
  onOpenAlgorithms?: () => void;
  onOpenHistory?: () => void;
  onOpenHallOfFame?: () => void;
  onOpenProtocol?: () => void;
}

export function Footer({
  wide = false,
  onOpenHowItWorks,
  onOpenAlgorithms,
  onOpenHistory,
  onOpenHallOfFame,
  onOpenProtocol,
}: FooterProps) {
  return (
    <footer className="mt-20">
      <div
        className={cn(
          "mx-auto border-t border-[#1B1414]/12 px-5 py-8 sm:px-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between text-xs text-[#84736D]",
          wide ? "max-w-[1060px]" : "max-w-[920px]"
        )}
      >
        <div className="space-y-1.5">
          <div className="text-[#5E504C]">
            An experiment with{" "}
            <a
              href="https://cryptography.consulting"
              target="_blank"
              rel="noreferrer"
              className="editorial-link text-[#6D2222] font-medium"
            >
              cryptography.consulting
            </a>
          </div>
          <p className="text-[11px] leading-relaxed text-[#84736D]">
            No private key is ever generated. Daily public keys derive deterministically from public drand randomness.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs">
          <a
            href="/how-it-works"
            onClick={(e) => {
              if (onOpenHowItWorks) {
                e.preventDefault();
                onOpenHowItWorks();
              }
            }}
            className="hover:text-[#1B1414] transition-colors"
          >
            How it works
          </a>
          <a
            href="/algorithms"
            onClick={(e) => {
              if (onOpenAlgorithms) {
                e.preventDefault();
                onOpenAlgorithms();
              }
            }}
            className="hover:text-[#1B1414] transition-colors"
          >
            Algorithms
          </a>
          <a
            href="/history"
            onClick={(e) => {
              if (onOpenHistory) {
                e.preventDefault();
                onOpenHistory();
              }
            }}
            className="hover:text-[#1B1414] transition-colors"
          >
            drand History
          </a>
          <a
            href="/hall-of-fame"
            onClick={(e) => {
              if (onOpenHallOfFame) {
                e.preventDefault();
                onOpenHallOfFame();
              }
            }}
            className="hover:text-[#1B1414] transition-colors"
          >
            Hall of Fame
          </a>
          {onOpenProtocol && (
            <button
              type="button"
              onClick={onOpenProtocol}
              className="hover:text-[#1B1414] transition-colors cursor-pointer"
            >
              Protocol
            </button>
          )}
          <a
            href="https://github.com/grittygrease/ecdlp.live"
            target="_blank"
            rel="noreferrer"
            className="hover:text-[#1B1414] transition-colors"
          >
            GitHub
          </a>
        </div>
      </div>
    </footer>
  );
}
