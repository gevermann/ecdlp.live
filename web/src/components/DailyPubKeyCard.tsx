import { useState } from "react";
import { AlertCircle, Check, CheckCircle2, ChevronDown, ChevronUp, Copy, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatDurationMs, formatReadableUtcDate } from "@/lib/format";
import { CURVE_PRESENTATION } from "@/lib/humanCopy";
import { useCopyFeedback } from "@/lib/useCopyFeedback";
import {
  getPublicKeyEncodingSpec,
  H2C_DERIVATION_VERSION,
  RFC9380_SPECS,
} from "@worker/curves";
import type { DerivedPublicKey } from "@worker/crypto";

interface DailyPubKeyCardProps {
  pk: DerivedPublicKey;
  round: number;
  utcDate: string;
  isHistorical: boolean;
  beaconTimeSec: number;
  randomnessHex: string;
  keyMatchVerified: boolean | null;
}

export function DailyPubKeyCard({
  pk,
  round,
  utcDate,
  isHistorical,
  beaconTimeSec,
  randomnessHex,
  keyMatchVerified,
}: DailyPubKeyCardProps) {
  const [derivationOpen, setDerivationOpen] = useState(false);
  const { copiedKey, copy } = useCopyFeedback();

  const estElapsedMs = Math.max(0, Date.now() - beaconTimeSec * 1000);
  const pres = CURVE_PRESENTATION[pk.curveId];
  const h2c = RFC9380_SPECS[pk.curveId];
  const encoding = getPublicKeyEncodingSpec(pk.curveId);
  const mapVersion = pk.derivationVersion ?? H2C_DERIVATION_VERSION;

  const isOddY = pk.curveId !== "ed25519" && pk.compressedHex.startsWith("03");

  return (
    <section
      aria-labelledby="daily-pubkey-heading"
      style={{
        backgroundColor: pres.rowBg,
        borderColor: pres.rowBorder,
      }}
      className="rounded-[3px] border px-3.5 py-2.5 sm:px-5 sm:py-4 space-y-2 sm:space-y-2.5"
    >
      <div className="flex items-center justify-between gap-3">
        <h2
          id="daily-pubkey-heading"
          className="text-sm font-semibold text-[#1B1414]"
        >
          {isHistorical
            ? `Public key Q (${formatReadableUtcDate(utcDate)})`
            : "Today's public key Q"}
        </h2>

        <Button
          variant="outline"
          size="sm"
          className="min-h-[32px] bg-[#FAF7F1]/90 hover:bg-[#FAF7F1]"
          onClick={() => copy("pk", pk.compressedHex)}
        >
          {copiedKey === "pk" ? (
            <>
              <Check className="h-3.5 w-3.5 text-[#27543E]" />
              <span className="text-[#27543E]">Copied Q</span>
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5" />
              <span>Copy Q</span>
            </>
          )}
        </Button>
      </div>

      {/* Full untruncated compressed public key */}
      <div
        data-testid="daily-public-key"
        className="font-mono text-[13.5px] sm:text-[17px] leading-[1.45] sm:leading-[1.5] font-medium text-[#1B1414] [overflow-wrap:anywhere] select-all"
      >
        {pk.compressedHex}
      </div>

      {isHistorical && (
        <p className="text-xs text-[#6D2222]">
          Past challenge ({utcDate} UTC), still open for submissions (elapsed{" "}
          <span className="tabular font-medium">{formatDurationMs(estElapsedMs)}</span>).
        </p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-xs text-[#524541]">
        <div>
          {keyMatchVerified === true ? (
            <span
              title="Your browser independently re-derived this exact public key Q from the verified drand randomness via RFC 9380"
              className="inline-flex items-center gap-1 font-medium text-[#27543E]"
            >
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              <span>Verified locally</span>
            </span>
          ) : keyMatchVerified === false ? (
            <span className="inline-flex items-center gap-1 font-medium text-[#A61C24]">
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
              <span>Local check failed</span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 text-[#574A45]">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
              <span>Verifying locally…</span>
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={() => setDerivationOpen((v) => !v)}
          aria-expanded={derivationOpen}
          className="inline-flex items-center gap-1 py-0.5 text-[#524541] hover:text-[#6D2222] transition-colors cursor-pointer whitespace-nowrap"
        >
          <span className="editorial-link">Derivation &amp; encoding</span>
          {derivationOpen ? (
            <ChevronUp className="h-3.5 w-3.5" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5" />
          )}
        </button>
      </div>

      {derivationOpen && (
        <div className="animate-reveal pt-3 border-t border-[#1B1414]/12 space-y-3 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className="font-mono text-[11.5px] font-medium text-[#1B1414] bg-[#FAF7F1]/85 border border-[#1B1414]/15 rounded-[2px] px-1.5 py-0.5"
              title={encoding.explanation}
            >
              {encoding.standard} · {encoding.formatFormula}
            </span>
            <span className="font-mono text-[11.5px] text-[#524541]">
              {h2c.rfcSection} · {h2c.suiteId}
            </span>
          </div>

          <p className="text-[#524541] leading-relaxed">
            Derived from the {utcDate} 00:00 UTC drand beacon; no private key was generated or is known.{" "}
            {encoding.explanation}
            {pk.curveId !== "ed25519" && (
              <>
                {" "}Prefix <code className="font-mono text-[#1B1414]">{isOddY ? "03" : "02"}</code>{" "}
                indicates <span className="font-medium text-[#1B1414]">{isOddY ? "odd y" : "even y"}</span>.
              </>
            )}
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
            <div className="flex items-baseline justify-between gap-2 bg-[#FAF7F1]/80 rounded-[2px] border border-[#1B1414]/10 px-2.5 py-1.5">
              <span className="text-[#574A45]">Map version</span>
              <span className="font-mono text-[11.5px] text-[#1B1414] font-medium">{mapVersion}</span>
            </div>
            <div className="flex items-baseline justify-between gap-2 bg-[#FAF7F1]/80 rounded-[2px] border border-[#1B1414]/10 px-2.5 py-1.5">
              <span className="text-[#574A45]">RFC 9380 params</span>
              <span className="font-mono text-[11.5px] text-[#1B1414] tabular">
                {h2c.map} · L={h2c.L}B · Z={h2c.zSigned}
              </span>
            </div>
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between text-xs text-[#574A45]">
              <span>RFC 9380 DST (§3.1)</span>
              <button
                type="button"
                onClick={() => copy("dst", h2c.dst)}
                className="editorial-link text-[#524541] cursor-pointer py-0.5"
              >
                {copiedKey === "dst" ? "Copied" : "Copy"}
              </button>
            </div>
            <div className="font-mono text-[11.5px] text-[#1B1414] [overflow-wrap:anywhere] select-all">
              {h2c.dst}
            </div>
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between text-xs text-[#574A45]">
              <span className="tabular">
                drand quicknet randomness (round #{round.toLocaleString("en-US")} · 32B)
              </span>
              <button
                type="button"
                onClick={() => copy("rand", randomnessHex)}
                className="editorial-link text-[#524541] cursor-pointer py-0.5"
              >
                {copiedKey === "rand" ? "Copied" : "Copy"}
              </button>
            </div>
            <div className="font-mono text-[11.5px] text-[#4C3F3B] [overflow-wrap:anywhere] select-all">
              {randomnessHex}
            </div>
          </div>

          {pk.x25519UHex && (
            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs text-[#574A45]">
                <span>X25519 Montgomery u (IETF RFC 7748 §4.1 · 32B LE)</span>
                <button
                  type="button"
                  onClick={() => copy("x25519", pk.x25519UHex!)}
                  className="editorial-link text-[#524541] cursor-pointer py-0.5"
                >
                  {copiedKey === "x25519" ? "Copied" : "Copy"}
                </button>
              </div>
              <div className="font-mono text-[11.5px] text-[#4C3F3B] [overflow-wrap:anywhere] select-all">
                {pk.x25519UHex}
              </div>
            </div>
          )}

          {pk.uncompressedHex && (
            <>
              <div className="space-y-1">
                <div className="flex items-center justify-between text-xs text-[#574A45]">
                  <span>Uncompressed SEC 1 v2.0 §2.3.3 (04 || X || Y · {encoding.uncompressedBytes}B)</span>
                  <button
                    type="button"
                    onClick={() => copy("sec1", pk.uncompressedHex!)}
                    className="editorial-link text-[#524541] cursor-pointer py-0.5"
                  >
                    {copiedKey === "sec1" ? "Copied" : "Copy"}
                  </button>
                </div>
                <div className="font-mono text-[11.5px] text-[#4C3F3B] [overflow-wrap:anywhere] select-all">
                  {pk.uncompressedHex}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                <div className="bg-[#FAF7F1]/80 rounded-[2px] border border-[#1B1414]/10 px-2.5 py-1.5 space-y-0.5">
                  <div className="text-[#574A45]">X coordinate (big-endian)</div>
                  <div className="font-mono text-[11.5px] text-[#1B1414] [overflow-wrap:anywhere] select-all">0x{pk.xHex}</div>
                </div>
                {pk.yHex && (
                  <div className="bg-[#FAF7F1]/80 rounded-[2px] border border-[#1B1414]/10 px-2.5 py-1.5 space-y-0.5">
                    <div className="text-[#574A45]">Y coordinate (big-endian)</div>
                    <div className="font-mono text-[11.5px] text-[#1B1414] [overflow-wrap:anywhere] select-all">0x{pk.yHex}</div>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </section>
  );
}
