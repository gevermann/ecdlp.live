import { Link } from "react-router";

interface FooterProps {
  /** Retained for backward compatibility; footer stays locked to the 920px archival rail across all routes. */
  width?: "default" | "wide" | "xl";
}

export function Footer(_props: FooterProps) {
  return (
    <footer className="mt-20">
      <div className="mx-auto px-5 sm:px-8 max-w-[920px]">
        <div className="border-t-[3px] border-double border-ink/24 py-7 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-xs text-ink-muted">
          <div className="inline-flex items-center gap-2 font-editorial text-sm text-ink-muted">
            <svg
              viewBox="0 0 28 16"
              aria-hidden="true"
              className="h-[11px] w-[19px] shrink-0 opacity-75"
            >
              <path
                d="M 27 14.8 C 21 11.4 17.5 10.6 14 11.8 C 9 13.4 2.5 12.2 2.5 8 C 2.5 3.8 9 2.6 14 4.2 C 17.5 5.4 21 4.6 27 1.2"
                fill="none"
                stroke="var(--accent-oxblood)"
                strokeWidth="1.35"
                strokeLinecap="round"
              />
            </svg>
            <span>
              <em className="italic">Built by</em>{" "}
              <a
                href="https://cryptography.consulting"
                target="_blank"
                rel="noreferrer"
                className="editorial-link text-oxblood font-medium not-italic"
              >
                cryptography.consulting
              </a>
            </span>
          </div>

          <nav aria-label="Footer" className="flex flex-wrap items-center gap-x-6 gap-y-1">
            <Link to="/log" className="hover:text-ink transition-colors">
              Log <span className="font-editorial italic text-oxblood/85">(beta)</span>
            </Link>
            <Link to="/protocol" className="hover:text-ink transition-colors">
              Protocol
            </Link>
            <a href="/feed.xml" className="hover:text-ink transition-colors">
              Feed
            </a>
            <a
              href="https://x.com/ecdlplive"
              target="_blank"
              rel="noreferrer"
              className="hover:text-ink transition-colors"
            >
              @ecdlplive
            </a>
            <a
              href="https://github.com/grittygrease/ecdlp.live"
              target="_blank"
              rel="noreferrer"
              className="hover:text-ink transition-colors"
            >
              GitHub
            </a>
          </nav>
        </div>
      </div>
    </footer>
  );
}
