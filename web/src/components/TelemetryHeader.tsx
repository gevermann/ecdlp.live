import { cn } from "@/lib/format";

export type HeaderPage =
  | "arena"
  | "curve"
  | "how-it-works"
  | "algorithms"
  | "history"
  | "hall-of-fame"
  | "admin";

interface TelemetryHeaderProps {
  activePage: HeaderPage;
  onNavigate: (
    page: "arena" | "how-it-works" | "algorithms" | "history" | "hall-of-fame"
  ) => void;
}

export function TelemetryHeader({ activePage, onNavigate }: TelemetryHeaderProps) {
  const isWidePage =
    activePage === "algorithms" ||
    activePage === "history" ||
    activePage === "hall-of-fame" ||
    activePage === "admin";

  const linkClass = (active: boolean) =>
    cn(
      "transition-colors whitespace-nowrap",
      active
        ? "text-[#6D2222] underline underline-offset-4 decoration-[#6D2222]"
        : "hover:text-[#1B1414]"
    );

  return (
    <header className="w-full">
      <div
        className={cn(
          "mx-auto flex h-16 items-center justify-between gap-4 px-5 sm:px-8 border-b border-[#1B1414]/10",
          isWidePage ? "max-w-[1060px]" : "max-w-[920px]"
        )}
      >
        <a
          href="/"
          onClick={(e) => {
            e.preventDefault();
            onNavigate("arena");
          }}
          className="font-display text-[17px] font-semibold uppercase tracking-[0.07em] text-[#1B1414] hover:text-[#6D2222] transition-colors whitespace-nowrap"
        >
          ecdlp<span className="text-[#6D2222]">.</span>live
        </a>

        <nav
          aria-label="Primary"
          className="flex items-center gap-4 sm:gap-6 text-[13px] text-[#5E504C]"
        >
          <a
            href="/how-it-works"
            onClick={(e) => {
              e.preventDefault();
              onNavigate("how-it-works");
            }}
            aria-current={activePage === "how-it-works" ? "page" : undefined}
            className={linkClass(activePage === "how-it-works")}
          >
            How it works
          </a>

          <a
            href="/algorithms"
            onClick={(e) => {
              e.preventDefault();
              onNavigate("algorithms");
            }}
            aria-current={activePage === "algorithms" ? "page" : undefined}
            className={linkClass(activePage === "algorithms")}
          >
            Algorithms
          </a>

          <a
            href="/history"
            onClick={(e) => {
              e.preventDefault();
              onNavigate("history");
            }}
            aria-current={activePage === "history" ? "page" : undefined}
            className={linkClass(activePage === "history")}
          >
            <span className="hidden sm:inline">drand </span>History
          </a>

          <a
            href="/hall-of-fame"
            onClick={(e) => {
              e.preventDefault();
              onNavigate("hall-of-fame");
            }}
            aria-current={activePage === "hall-of-fame" ? "page" : undefined}
            className={linkClass(activePage === "hall-of-fame")}
          >
            Hall of Fame
          </a>

          <a
            href="https://github.com/grittygrease/ecdlp.live"
            target="_blank"
            rel="noreferrer"
            className="hidden sm:inline hover:text-[#1B1414] transition-colors whitespace-nowrap"
          >
            Source
          </a>
        </nav>
      </div>
    </header>
  );
}
