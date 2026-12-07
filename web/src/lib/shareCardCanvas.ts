import { formatDurationMs, formatReadableUtcDate, middleTruncate } from "@/lib/format";
import { CURVE_PRESENTATION } from "@/lib/humanCopy";
import {
  getPublicKeyEncodingSpec,
  H2C_DERIVATION_VERSION,
  RFC9380_SPECS,
  type CurveId,
} from "@worker/curves";

export interface ShareCardInput {
  proofId: number;
  curveId: CurveId;
  handle: string;
  utcDate: string;
  round: number;
  solveMs: number;
  computeMs: number | null;
  publicKeyHex: string;
  signatureHex: string;
  derivationVersion?: string;
  signatureVerified?: boolean;
  randomnessVerified?: boolean;
}

/**
 * Renders a crisp 1200x630 archival-editorial PNG share card combining:
 * - Stripe Press warm cream frame & corner micro-metadata
 * - Supabase structured technical proof panel
 * - Unambiguous timing labels (Elapsed since 00:00 UTC vs Local compute)
 */
export function renderVerifiedResultShareCard(input: ShareCardInput): string {
  const W = 1200;
  const H = 630;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D context unavailable");

  const pres = CURVE_PRESENTATION[input.curveId];
  const h2c = RFC9380_SPECS[input.curveId];
  const enc = getPublicKeyEncodingSpec(input.curveId);
  const mapVersion = input.derivationVersion ?? H2C_DERIVATION_VERSION;

  // 1. Warm archival cream canvas + subtle outer frame
  ctx.fillStyle = "#F4EFE6";
  ctx.fillRect(0, 0, W, H);

  // Subtle top accent bar colored by curve difficulty band
  ctx.fillStyle = pres.accentHex;
  ctx.fillRect(0, 0, W, 10);

  // Editorial inner hairline frame (Stripe Press inspired)
  ctx.strokeStyle = "rgba(27, 20, 20, 0.16)";
  ctx.lineWidth = 1.5;
  ctx.strokeRect(36, 36, W - 72, H - 72);

  // 2. Top Header Strip: Plus Jakarta Sans ECDLP + flat dark incandescent LIVE sign left + proof receipt right
  ctx.fillStyle = "#1B1414";
  ctx.font = '600 28px "Plus Jakarta Sans", "Archivo", "Helvetica Neue", sans-serif';
  ctx.fillText("ECDLP", 68, 86);

  const ecdlpW = ctx.measureText("ECDLP").width;
  const signX = Math.round(68 + ecdlpW + 10);
  const signY = 61;
  const signW = 76;
  const signH = 29;
  ctx.fillStyle = "#171412";
  ctx.beginPath();
  ctx.roundRect(signX, signY, signW, signH, 3);
  ctx.fill();

  // Warm incandescent LIVE lettering inside the flat dark sign face
  ctx.fillStyle = "#FFE69F";
  ctx.font = '700 18px "IBM Plex Mono", monospace';
  ctx.fillText("LIVE", signX + 14, signY + 21);

  ctx.fillStyle = "#574A45";
  ctx.font = '500 15px "Archivo", "Helvetica Neue", sans-serif';
  const topRight = `Proof #${input.proofId} · ${formatReadableUtcDate(input.utcDate)} UTC`;
  const topRightW = ctx.measureText(topRight).width;
  ctx.fillText(topRight, W - 68 - topRightW, 82);

  // Hairline rule under header
  ctx.strokeStyle = "rgba(27, 20, 20, 0.12)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(68, 108);
  ctx.lineTo(W - 68, 108);
  ctx.stroke();

  // 3. Left Zone (Editorial Result Summary): x = 68..660
  // Category & Curve pill (draws 2^exp with native Archivo digits instead of Unicode superscripts)
  const catPrefix = `${pres.bandLabel} · ${pres.curveName} · ${pres.rhoApprox ? "~" : ""}2`;
  ctx.fillStyle = pres.accentHex;
  ctx.font = '600 16px "Archivo", "Helvetica Neue", sans-serif';
  ctx.fillText(catPrefix, 68, 154);
  const prefixW = ctx.measureText(catPrefix).width;
  ctx.font = '600 11.5px "Archivo", "Helvetica Neue", sans-serif';
  const expText = String(pres.log2Work);
  ctx.fillText(expText, 68 + prefixW + 0.5, 147);
  const expW = ctx.measureText(expText).width;
  ctx.font = '600 16px "Archivo", "Helvetica Neue", sans-serif';
  ctx.fillText(" ops", 68 + prefixW + expW + 1, 154);

  // Personal solver headline (Supabase-inspired human framing)
  ctx.fillStyle = "#1B1414";
  ctx.font = '700 44px "Archivo", "Helvetica Neue", sans-serif';
  ctx.fillText(input.handle, 68, 214);

  ctx.fillStyle = "#524541";
  ctx.font = '500 24px "Archivo", "Helvetica Neue", sans-serif';
  ctx.fillText(`solved ${pres.curveName} · ${formatReadableUtcDate(input.utcDate)}`, 68, 254);

  // Dominant Official Elapsed Metric Box
  ctx.fillStyle = "#FAF7F1";
  ctx.fillRect(68, 286, 560, 126);
  ctx.strokeStyle = pres.accentHex;
  ctx.lineWidth = 2;
  ctx.strokeRect(68, 286, 560, 126);

  ctx.fillStyle = "#574A45";
  ctx.font = '500 14px "Archivo", "Helvetica Neue", sans-serif';
  ctx.fillText("Solve time", 90, 324);

  ctx.fillStyle = "#1B1414";
  ctx.font = '700 50px "Archivo", "Helvetica Neue", sans-serif';
  ctx.fillText(formatDurationMs(input.solveMs), 90, 386);

  // Verification status pills (specific & attached to claim)
  const badgeY = 456;
  ctx.fillStyle = "#27543E";
  ctx.font = '600 15px "Archivo", "Helvetica Neue", sans-serif';
  const sigBadge = input.signatureVerified === true ? "✓ Signature verified" : "● Signature unchecked";
  const randBadge =
    input.randomnessVerified === true
      ? "✓ Randomness verified (BLS12-381)"
      : "● drand beacon unchecked";
  ctx.fillText(sigBadge, 68, badgeY);
  ctx.fillText(randBadge, 68, badgeY + 28);

  // 4. Right Zone (Structured Technical Proof Receipt, Supabase/Frontrun inspired): x = 668..1132
  const rx = 668;
  const ry = 136;
  const rw = 464;
  const rh = 368;
  ctx.fillStyle = "#1B1414";
  ctx.fillRect(rx, ry, rw, rh);

  // Receipt top header
  ctx.fillStyle = "#F4C76B";
  ctx.font = '600 13.5px "Archivo", "Helvetica Neue", sans-serif';
  ctx.fillText("Cryptographic proof receipt", rx + 24, ry + 34);

  ctx.strokeStyle = "rgba(244, 239, 230, 0.16)";
  ctx.beginPath();
  ctx.moveTo(rx + 24, ry + 50);
  ctx.lineTo(rx + rw - 24, ry + 50);
  ctx.stroke();

  const rows: Array<[string, string]> = [
    ["drand round", `#${input.round.toLocaleString("en-US")} (quicknet)`],
    ["Map version", `${mapVersion} · ${h2c.rfcSection}`],
    ["Hash-to-curve suite", h2c.suiteId],
    ["Key format", `${enc.standard} (${enc.compressedBytes}B)`],
    ["Public key Q", middleTruncate(input.publicKeyHex, 14, 10)],
    ["Signature", middleTruncate(input.signatureHex, 14, 10)],
  ];

  let curY = ry + 84;
  for (const [label, val] of rows) {
    ctx.fillStyle = "rgba(244, 239, 230, 0.62)";
    ctx.font = '500 12px "Archivo", "Helvetica Neue", sans-serif';
    ctx.fillText(label, rx + 24, curY);

    ctx.fillStyle = "#FAF7F1";
    ctx.font = '500 13.5px "IBM Plex Mono", monospace';
    ctx.fillText(val, rx + 24, curY + 19);
    curY += 45;
  }

  // 5. Bottom Footer Strip
  ctx.strokeStyle = "rgba(27, 20, 20, 0.12)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(68, H - 92);
  ctx.lineTo(W - 68, H - 92);
  ctx.stroke();

  ctx.fillStyle = "#574A45";
  ctx.font = '500 14px "Archivo", "Helvetica Neue", sans-serif';
  ctx.fillText(`https://ecdlp.live/proof/${input.proofId}`, 68, H - 58);

  const footerRight = "cryptography.consulting";
  const fw = ctx.measureText(footerRight).width;
  ctx.fillText(footerRight, W - 68 - fw, H - 58);

  return canvas.toDataURL("image/png");
}
