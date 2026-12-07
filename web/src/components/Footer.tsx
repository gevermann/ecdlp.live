import { Link } from "react-router";

interface FooterProps {
  width?: "default" | "wide" | "xl";
}

export function Footer(_props: FooterProps) {
  return (
    <footer className="mt-20">
      <div className="mx-auto max-w-[920px] border-t border-[#1B1414]/12 px-5 py-7 sm:px-8 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-xs text-[#574A45]">
        <div>
          Built by{" "}
          <a
            href="https://cryptography.consulting"
            target="_blank"
            rel="noreferrer"
            className="editorial-link text-[#6D2222] font-medium"
          >
            cryptography.consulting
          </a>
        </div>

        <nav aria-label="Footer" className="flex items-center gap-x-6">
          <Link to="/protocol" className="hover:text-[#1B1414] transition-colors">
            Protocol
          </Link>
          <a href="/feed.xml" className="hover:text-[#1B1414] transition-colors">
            Feed
          </a>
          <a
            href="https://x.com/ecdlplive"
            target="_blank"
            rel="noreferrer"
            className="hover:text-[#1B1414] transition-colors"
          >
            @ecdlplive
          </a>
          <a
            href="https://github.com/grittygrease/ecdlp.live"
            target="_blank"
            rel="noreferrer"
            className="hover:text-[#1B1414] transition-colors"
          >
            GitHub
          </a>
        </nav>
      </div>
    </footer>
  );
}
