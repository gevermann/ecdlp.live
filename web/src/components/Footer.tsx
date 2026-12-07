import { Link } from "react-router";

interface FooterProps {
  width?: "default" | "wide" | "xl";
}

export function Footer(_props: FooterProps) {
  return (
    <footer className="mt-20">
      <div className="mx-auto max-w-[920px] border-t border-ink/12 px-5 py-7 sm:px-8 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-xs text-ink-muted">
        <div>
          Built by{" "}
          <a
            href="https://cryptography.consulting"
            target="_blank"
            rel="noreferrer"
            className="editorial-link text-oxblood font-medium"
          >
            cryptography.consulting
          </a>
        </div>

        <nav aria-label="Footer" className="flex items-center gap-x-6">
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
    </footer>
  );
}
