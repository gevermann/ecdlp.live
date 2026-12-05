import { ExternalLink } from "lucide-react";

interface FooterProps {
  onOpenArchitecture?: () => void;
  onOpenAdmin?: () => void;
}

export function Footer({ onOpenArchitecture, onOpenAdmin }: FooterProps) {
  return (
    <footer className="mt-10 border-t border-[#232B27] bg-[#070809]">
      <div className="mx-auto flex max-w-[1360px] flex-col gap-3 px-4 py-6 text-xs text-[#9CA9A0] sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
        <div className="space-y-1">
          <div className="text-[#EEF2ED] font-medium">
            Built &amp; maintained with{" "}
            <a
              href="https://cryptography.consulting"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-[#B8FF00] underline underline-offset-4 hover:text-[#D4FF66]"
            >
              cryptography.consulting
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>
          <p className="text-[11px] text-[#69776E]">
            Zero private keys generated · Public keys derived via NUMS SHA-512 from League of Entropy drand quicknet · Browser WebCrypto + Rust/WASM verification.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-4 font-mono text-[11px]">
          <a
            href="/architecture"
            onClick={(e) => {
              if (onOpenArchitecture) {
                e.preventDefault();
                onOpenArchitecture();
              }
            }}
            className="text-[#EEF2ED] hover:text-[#B8FF00] transition-colors"
          >
            Architecture &amp; ECDLP
          </a>
          <a
            href="https://cryptography.consulting"
            target="_blank"
            rel="noreferrer"
            className="text-[#9CA9A0] hover:text-[#EEF2ED] transition-colors"
          >
            cryptography.consulting
          </a>
          <a
            href="https://github.com/grittygrease/ecdlp.live"
            target="_blank"
            rel="noreferrer"
            className="text-[#9CA9A0] hover:text-[#EEF2ED] transition-colors"
          >
            github.com/grittygrease/ecdlp.live
          </a>
          <a
            href="https://drand.love"
            target="_blank"
            rel="noreferrer"
            className="text-[#9CA9A0] hover:text-[#EEF2ED] transition-colors"
          >
            drand quicknet
          </a>
          <a
            href="/admin"
            onClick={(e) => {
              if (onOpenAdmin) {
                e.preventDefault();
                onOpenAdmin();
              }
            }}
            className="text-[#69776E] hover:text-[#9CA9A0] transition-colors"
          >
            Admin
          </a>
        </div>
      </div>
    </footer>
  );
}
