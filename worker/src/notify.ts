import { getCurveMeta, type CurveId } from "./curves";
import { getSpecialKeySpec, type SpecialKeySlug } from "./specialKeys";

export const NOTIFY_FROM = {
  email: "alerts@ecdlp.live",
  name: "ecdlp.live",
} as const;

export interface SolutionNotificationPayload {
  submissionId: number;
  curveId: CurveId;
  round: number;
  utcDate: string;
  handle: string;
  solveMs: number;
  computeMs: number | null;
  clientMeta: string | null;
  dailyRank: number;
  isFirstBlood: boolean;
  isAllTimeRecord: boolean;
  isProductionBreach: boolean;
  country: string | null;
  colo: string | null;
}

export function formatNotifyDurationMs(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return "0ms";
  if (ms < 1000) return `${Math.round(ms)}ms`;
  const totalSec = Math.floor(ms / 1000);
  const remMs = Math.floor(ms % 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const pad2 = (n: number) => String(n).padStart(2, "0");
  const pad3 = (n: number) => String(n).padStart(3, "0");
  if (h > 0) return `${h}h ${pad2(m)}m ${pad2(s)}s`;
  if (m > 0) return `${m}m ${pad2(s)}.${pad3(remMs)}s`;
  return `${s}.${pad3(remMs)}s`;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export interface NotifyEmailOptions {
  environment?: string;
  publicOrigin?: string;
  enabled?: boolean;
  to?: string;
}

export function buildSolutionEmail(
  payload: SolutionNotificationPayload,
  opts: NotifyEmailOptions = {}
): {
  subject: string;
  text: string;
  html: string;
} {
  const meta = getCurveMeta(payload.curveId);
  const solveStr = formatNotifyDurationMs(payload.solveMs);
  const computeStr =
    payload.computeMs !== null ? formatNotifyDurationMs(payload.computeMs) : "not reported";
  const isStaging = (opts.environment ?? "production") !== "production";
  const origin = (opts.publicOrigin || "https://ecdlp.live").replace(/\/+$/, "");
  const envPrefix = isStaging ? "[STAGING] " : "";

  let subject: string;
  if (payload.isProductionBreach) {
    const recTag = payload.isAllTimeRecord ? " [NEW RECORD]" : "";
    subject = `${envPrefix}[ecdlp.live] PRODUCTION BREACH (${meta.displayName}): ${payload.handle} in ${solveStr}${recTag}`;
  } else if (payload.isAllTimeRecord) {
    subject = `${envPrefix}[ecdlp.live] ${meta.displayName} NEW RECORD: ${payload.handle} in ${solveStr}`;
  } else if (payload.isFirstBlood) {
    subject = `${envPrefix}[ecdlp.live] ${meta.displayName} (daily #1, not record): ${payload.handle} in ${solveStr}`;
  } else {
    subject = `${envPrefix}[ecdlp.live] ${meta.displayName} (#${payload.dailyRank} today, not record): ${payload.handle} in ${solveStr}`;
  }

  const recordStatus = payload.isAllTimeRecord
    ? "Yes (broke all-time curve record)"
    : `No (daily rank #${payload.dailyRank}${payload.isFirstBlood ? ", first solve today" : ""})`;

  const location = [payload.country, payload.colo ? `colo ${payload.colo}` : null]
    .filter(Boolean)
    .join(" / ") || "unknown";

  const proofUrl = `${origin}/proof/${payload.submissionId}`;
  const bundleUrl = `${origin}/api/proof/${payload.submissionId}/bundle`;
  const curveUrl = `${origin}/curve/${payload.curveId}?date=${payload.utcDate}`;
  const adminUrl = `${origin}/admin`;

  const textLines = [
    payload.isProductionBreach
      ? `ALERT: PRODUCTION CURVE BREACHED (${meta.displayName})`
      : `New verified solution on ecdlp.live (${meta.displayName})`,
    "",
    `Curve:          ${meta.displayName} (${payload.curveId}, ${meta.bits}-bit)`,
    `Handle:         ${payload.handle}`,
    `Record broken:  ${recordStatus}`,
    `Solve time:     ${solveStr} (elapsed since challenge published)`,
    `UTC date/round: ${payload.utcDate} UTC (drand round #${payload.round})`,
    `Compute (self): ${computeStr}`,
    `Client:         ${payload.clientMeta ?? "not reported"}`,
    `Origin:         ${location}`,
    "",
    `Proof page:     ${proofUrl}`,
    `Offline bundle: ${bundleUrl}`,
    `Curve page:     ${curveUrl}`,
    `Admin view:     ${adminUrl}`,
  ];
  const text = textLines.join("\n");

  const accent = payload.isProductionBreach
    ? "#A61C24"
    : payload.isAllTimeRecord
      ? "#6D2222"
      : "#27543E";
  const bannerLabel = `${envPrefix}${
    payload.isProductionBreach
      ? `PRODUCTION CURVE BREACHED: ${escapeHtml(meta.displayName)}`
      : payload.isAllTimeRecord
        ? `NEW ALL-TIME RECORD: ${escapeHtml(meta.displayName)}`
        : `New verified solve: ${escapeHtml(meta.displayName)}`
  }`;

  const html = `<!doctype html>
<html>
  <body style="margin:0;padding:24px;background:#F4EFE6;color:#1B1414;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;">
    <div style="max-width:580px;margin:0 auto;background:#FAF7F1;border:1px solid rgba(27,20,20,0.14);border-top:4px solid ${accent};border-radius:3px;padding:20px 24px;">
      <div style="font-size:12px;font-weight:600;color:${accent};margin-bottom:6px;">${bannerLabel}</div>
      <h1 style="margin:0 0 16px;font-size:20px;line-height:1.25;color:#1B1414;">
        <code>${escapeHtml(payload.handle)}</code> solved ${escapeHtml(meta.displayName)} in ${escapeHtml(solveStr)}
      </h1>
      <table style="width:100%;border-collapse:collapse;font-size:13px;line-height:1.5;">
        <tr><td style="padding:5px 12px 5px 0;color:#574A45;white-space:nowrap;">Curve</td><td style="padding:5px 0;font-family:ui-monospace,Menlo,monospace;color:#1B1414;">${escapeHtml(meta.displayName)} (${escapeHtml(payload.curveId)}, ${meta.bits}-bit)</td></tr>
        <tr><td style="padding:5px 12px 5px 0;color:#574A45;white-space:nowrap;">Broke record?</td><td style="padding:5px 0;font-weight:600;color:${payload.isAllTimeRecord ? "#6D2222" : "#1B1414"};">${escapeHtml(recordStatus)}</td></tr>
        <tr><td style="padding:5px 12px 5px 0;color:#574A45;white-space:nowrap;">Solve time</td><td style="padding:5px 0;font-family:ui-monospace,Menlo,monospace;color:#1B1414;">${escapeHtml(solveStr)}</td></tr>
        <tr><td style="padding:5px 12px 5px 0;color:#574A45;white-space:nowrap;">UTC date / round</td><td style="padding:5px 0;font-family:ui-monospace,Menlo,monospace;color:#1B1414;">${escapeHtml(payload.utcDate)} UTC (#${payload.round})</td></tr>
        <tr><td style="padding:5px 12px 5px 0;color:#574A45;white-space:nowrap;">Compute (self-reported)</td><td style="padding:5px 0;font-family:ui-monospace,Menlo,monospace;color:#4C3F3B;">${escapeHtml(computeStr)}</td></tr>
        <tr><td style="padding:5px 12px 5px 0;color:#574A45;white-space:nowrap;">Client</td><td style="padding:5px 0;font-family:ui-monospace,Menlo,monospace;color:#4C3F3B;word-break:break-word;">${escapeHtml(payload.clientMeta ?? "not reported")}</td></tr>
        <tr><td style="padding:5px 12px 5px 0;color:#574A45;white-space:nowrap;">Origin</td><td style="padding:5px 0;font-family:ui-monospace,Menlo,monospace;color:#4C3F3B;">${escapeHtml(location)}</td></tr>
      </table>
      <div style="margin-top:18px;padding-top:14px;border-top:1px solid rgba(27,20,20,0.12);font-size:13px;">
        <a href="${proofUrl}" style="color:#6D2222;font-weight:600;margin-right:16px;">Inspect proof #${payload.submissionId}</a>
        <a href="${curveUrl}" style="color:#524541;margin-right:16px;">Curve page</a>
        <a href="${bundleUrl}" style="color:#524541;margin-right:16px;">JSON bundle</a>
        <a href="${adminUrl}" style="color:#524541;">Admin</a>
      </div>
    </div>
  </body>
</html>`;

  return { subject, text, html };
}

/**
 * Suppresses outbound notification emails for high-volume in-browser solvable curves
 * (ecdlp-36, ecdlp-52, ss-36, ss-52) while keeping alerts active for all CLI/GPU/cluster/canary curves.
 */
export function shouldNotifyByEmail(curveId: CurveId): boolean {
  return !getCurveMeta(curveId).browserSolvable;
}

export async function sendSolutionNotificationEmail(
  emailBinding: SendEmail | undefined,
  payload: SolutionNotificationPayload,
  opts: NotifyEmailOptions = {}
): Promise<void> {
  if (!emailBinding) return;
  if (!shouldNotifyByEmail(payload.curveId)) return;
  if (opts.enabled === false) {
    console.log(
      JSON.stringify({
        event: "notify_email_skipped",
        reason: "disabled",
        environment: opts.environment ?? "production",
        submissionId: payload.submissionId,
        curveId: payload.curveId,
      })
    );
    return;
  }
  const recipient = opts.to?.trim();
  if (!recipient) {
    console.log(
      JSON.stringify({
        event: "notify_email_skipped",
        reason: "missing_recipient",
        environment: opts.environment ?? "production",
        submissionId: payload.submissionId,
        curveId: payload.curveId,
      })
    );
    return;
  }
  const { subject, text, html } = buildSolutionEmail(payload, opts);
  try {
    const res = await emailBinding.send({
      from: NOTIFY_FROM,
      to: recipient,
      subject,
      text,
      html,
    });
    console.log(
      JSON.stringify({
        event: "notify_email_sent",
        submissionId: payload.submissionId,
        curveId: payload.curveId,
        isAllTimeRecord: payload.isAllTimeRecord,
        isProductionBreach: payload.isProductionBreach,
        messageId: res?.messageId ?? null,
      })
    );
  } catch (err) {
    console.error(
      JSON.stringify({
        event: "notify_email_error",
        submissionId: payload.submissionId,
        curveId: payload.curveId,
        error: err instanceof Error ? err.message : String(err),
      })
    );
  }
}

export interface SpecialKeyBreachNotificationPayload {
  proofId: number;
  slug: SpecialKeySlug;
  handle: string;
  verifiedAtMs: number;
  clientMeta: string | null;
  country: string | null;
  colo: string | null;
}

export function buildSpecialKeyBreachEmail(
  payload: SpecialKeyBreachNotificationPayload,
  opts: NotifyEmailOptions = {}
): {
  subject: string;
  text: string;
  html: string;
} {
  const spec = getSpecialKeySpec(payload.slug);
  const meta = getCurveMeta(spec.curveId);
  const isStaging = (opts.environment ?? "production") !== "production";
  const origin = (opts.publicOrigin || "https://ecdlp.live").replace(/\/+$/, "");
  const envPrefix = isStaging ? "[STAGING] " : "";
  const verifiedIso = new Date(payload.verifiedAtMs).toISOString();
  const location =
    [payload.country, payload.colo ? `colo ${payload.colo}` : null]
      .filter(Boolean)
      .join(" / ") || "unknown";

  const keyUrl = `${origin}/vault/${spec.slug}`;
  const bundleUrl = `${origin}/api/special/proof/${payload.proofId}/bundle`;
  const adminUrl = `${origin}/admin`;

  const subject = `${envPrefix}[ecdlp.live] VAULT KEY BREACHED (${spec.name} / ${meta.displayName}): ${payload.handle}`;

  const text = [
    `ALERT: FAMOUS PUBLIC KEY BREACHED (${spec.name})`,
    "",
    `Famous key:     ${spec.name} (${spec.slug})`,
    `Curve:          ${meta.displayName} (${spec.curveId}, ${meta.bits}-bit)`,
    `Handle:         ${payload.handle}`,
    `Interpretation: ${spec.breachInterpretation}`,
    `Verified (UTC): ${verifiedIso}`,
    `Client:         ${payload.clientMeta ?? "not reported"}`,
    `Origin:         ${location}`,
    "",
    `Key page:       ${keyUrl}`,
    `Offline bundle: ${bundleUrl}`,
    `Admin X review: ${adminUrl}`,
    "",
    "NOTE: X broadcast is held for manual verification in /admin.",
  ].join("\n");

  const html = `<!doctype html>
<html>
  <body style="margin:0;padding:24px;background:#F4EFE6;color:#1B1414;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;">
    <div style="max-width:580px;margin:0 auto;background:#FAF7F1;border:1px solid rgba(27,20,20,0.14);border-top:4px solid #A61C24;border-radius:3px;padding:20px 24px;">
      <div style="font-size:12px;font-weight:600;color:#A61C24;margin-bottom:6px;">${envPrefix}FAMOUS PUBLIC KEY BREACHED: ${escapeHtml(spec.name)}</div>
      <h1 style="margin:0 0 12px;font-size:20px;line-height:1.25;color:#1B1414;">
        <code>${escapeHtml(payload.handle)}</code> submitted a validated signature for ${escapeHtml(spec.name)}
      </h1>
      <p style="margin:0 0 14px;font-size:13px;line-height:1.5;color:#4C3F3B;">${escapeHtml(spec.breachInterpretation)}</p>
      <table style="width:100%;border-collapse:collapse;font-size:13px;line-height:1.5;">
        <tr><td style="padding:5px 12px 5px 0;color:#574A45;white-space:nowrap;">Curve</td><td style="padding:5px 0;font-family:ui-monospace,Menlo,monospace;color:#1B1414;">${escapeHtml(meta.displayName)} (${escapeHtml(spec.curveId)}, ${meta.bits}-bit)</td></tr>
        <tr><td style="padding:5px 12px 5px 0;color:#574A45;white-space:nowrap;">Verified UTC</td><td style="padding:5px 0;font-family:ui-monospace,Menlo,monospace;color:#1B1414;">${escapeHtml(verifiedIso)}</td></tr>
        <tr><td style="padding:5px 12px 5px 0;color:#574A45;white-space:nowrap;">Client</td><td style="padding:5px 0;font-family:ui-monospace,Menlo,monospace;color:#4C3F3B;word-break:break-word;">${escapeHtml(payload.clientMeta ?? "not reported")}</td></tr>
        <tr><td style="padding:5px 12px 5px 0;color:#574A45;white-space:nowrap;">Origin</td><td style="padding:5px 0;font-family:ui-monospace,Menlo,monospace;color:#4C3F3B;">${escapeHtml(location)}</td></tr>
      </table>
      <div style="margin-top:18px;padding-top:14px;border-top:1px solid rgba(27,20,20,0.12);font-size:13px;">
        <a href="${keyUrl}" style="color:#6D2222;font-weight:600;margin-right:16px;">Inspect key page</a>
        <a href="${bundleUrl}" style="color:#524541;margin-right:16px;">JSON bundle</a>
        <a href="${adminUrl}" style="color:#524541;">Admin (X draft held)</a>
      </div>
    </div>
  </body>
</html>`;

  return { subject, text, html };
}

export async function sendSpecialKeyBreachEmail(
  emailBinding: SendEmail | undefined,
  payload: SpecialKeyBreachNotificationPayload,
  opts: NotifyEmailOptions = {}
): Promise<void> {
  if (!emailBinding) return;
  if (opts.enabled === false) return;
  const recipient = opts.to?.trim();
  if (!recipient) return;
  const { subject, text, html } = buildSpecialKeyBreachEmail(payload, opts);
  try {
    const res = await emailBinding.send({
      from: NOTIFY_FROM,
      to: recipient,
      subject,
      text,
      html,
    });
    console.log(
      JSON.stringify({
        event: "special_breach_email_sent",
        proofId: payload.proofId,
        slug: payload.slug,
        messageId: res?.messageId ?? null,
      })
    );
  } catch (err) {
    console.error(
      JSON.stringify({
        event: "special_breach_email_error",
        proofId: payload.proofId,
        slug: payload.slug,
        error: err instanceof Error ? err.message : String(err),
      })
    );
  }
}

export interface PendingValidationNotificationPayload {
  pendingId: number;
  kind: "curve" | "special";
  curveId: CurveId;
  specialSlug: SpecialKeySlug | null;
  round: number | null;
  utcDate: string | null;
  handle: string;
  submittedAtMs: number;
  solveMs: number | null;
  computeMs: number | null;
  clientMeta: string | null;
  country: string | null;
  colo: string | null;
  signatureFingerprintSha256: string;
}

export function buildPendingValidationEmail(
  payload: PendingValidationNotificationPayload,
  opts: NotifyEmailOptions = {}
): {
  subject: string;
  text: string;
  html: string;
} {
  const meta = getCurveMeta(payload.curveId);
  const spec = payload.specialSlug ? getSpecialKeySpec(payload.specialSlug) : null;
  const isVault = payload.kind === "special" && spec !== null;
  const isStaging = (opts.environment ?? "production") !== "production";
  const origin = (opts.publicOrigin || "https://ecdlp.live").replace(/\/+$/, "");
  const envPrefix = isStaging ? "[STAGING] " : "";
  const submittedIso = new Date(payload.submittedAtMs).toISOString();
  const solveStr = payload.solveMs !== null ? formatNotifyDurationMs(payload.solveMs) : null;
  const computeStr =
    payload.computeMs !== null ? formatNotifyDurationMs(payload.computeMs) : "not reported";
  const location =
    [payload.country, payload.colo ? `colo ${payload.colo}` : null]
      .filter(Boolean)
      .join(" / ") || "unknown";
  const fpPrefix = payload.signatureFingerprintSha256.slice(0, 16);

  const adminUrl = `${origin}/admin#pending-${payload.pendingId}`;
  const adminBundleUrl = `${origin}/api/admin/pending/${payload.kind}/${payload.pendingId}/bundle`;
  const targetLabel = isVault ? `Vault: ${spec.name} (${meta.displayName})` : meta.displayName;

  let subject: string;
  if (isVault) {
    subject = `${envPrefix}[ecdlp.live] URGENT PENDING VALIDATION (Vault: ${spec.name} / ${meta.displayName}): ${payload.handle}`;
  } else if (meta.belowProductionLine) {
    subject = `${envPrefix}[ecdlp.live] URGENT PENDING VALIDATION (CANARY ${meta.displayName}): ${payload.handle} in ${solveStr}`;
  } else {
    subject = `${envPrefix}[ecdlp.live] PENDING VALIDATION (${meta.displayName}): ${payload.handle} in ${solveStr}`;
  }

  const verifyCmd = `ECDLP_ADMIN_TOKEN="$ADMIN_TOKEN" python3 scripts/independent-verify-bundle.py ${adminBundleUrl}`;

  const textLines = [
    `OFFLINE VALIDATION REQUIRED: ${targetLabel} (Pending Receipt #${payload.pendingId})`,
    "",
    "Public state: HELD as pending_validation (canary upright, banner off, raw signature private, RSS & X blocked).",
    "",
    `Pending ID:     #${payload.pendingId} (${payload.kind})`,
    `Target:         ${targetLabel}`,
    `Handle:         ${payload.handle}`,
    `Locked UTC:     ${submittedIso}`,
    ...(solveStr !== null ? [`Locked elapsed: ${solveStr} (${payload.utcDate} UTC, drand round #${payload.round})`] : []),
    ...(isVault ? [`Key nature:     ${spec.keyNature}`, `Interpretation: ${spec.breachInterpretation}`] : []),
    `Compute (self): ${computeStr}`,
    `Client:         ${payload.clientMeta ?? "not reported"}`,
    `Origin:         ${location}`,
    `Fingerprint:    ${fpPrefix} (${payload.signatureFingerprintSha256})`,
    "",
    `Admin review:   ${adminUrl}`,
    `Offline audit:  ${verifyCmd}`,
    "Or download the pending JSON bundle from /admin and run: python3 scripts/independent-verify-bundle.py <file.json>",
  ];
  const text = textLines.join("\n");

  const accent = "#8A5A19";
  const badgeText = isVault
    ? `${envPrefix}URGENT OFFLINE VALIDATION: THE VAULT (${escapeHtml(spec.name)})`
    : meta.belowProductionLine
      ? `${envPrefix}URGENT OFFLINE VALIDATION: PRODUCTION CANARY (${escapeHtml(meta.displayName)})`
      : `${envPrefix}OFFLINE VALIDATION REQUIRED (>=2^60): ${escapeHtml(meta.displayName)}`;

  const html = `<!doctype html>
<html>
  <body style="margin:0;padding:24px;background:#F4EFE6;color:#1B1414;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;">
    <div style="max-width:600px;margin:0 auto;background:#FAF7F1;border:1px solid rgba(27,20,20,0.14);border-top:4px solid ${accent};border-radius:3px;padding:20px 24px;">
      <div style="font-size:12px;font-weight:600;color:${accent};margin-bottom:6px;">${badgeText}</div>
      <h1 style="margin:0 0 10px;font-size:19px;line-height:1.3;color:#1B1414;">
        <code>${escapeHtml(payload.handle)}</code> submitted a valid signature for ${escapeHtml(targetLabel)}
      </h1>
      <p style="margin:0 0 14px;font-size:13px;line-height:1.5;color:#4C3F3B;">
        <strong>Public state: HELD as pending_validation.</strong> The canary remains upright, the global banner is off, the raw signature and JSON bundle are private, and no X draft has been created. Elapsed time and timestamp are locked.
      </p>
      <table style="width:100%;border-collapse:collapse;font-size:13px;line-height:1.5;">
        <tr><td style="padding:4px 12px 4px 0;color:#574A45;white-space:nowrap;">Receipt</td><td style="padding:4px 0;font-family:ui-monospace,Menlo,monospace;color:#1B1414;">#${payload.pendingId} (${payload.kind})</td></tr>
        <tr><td style="padding:4px 12px 4px 0;color:#574A45;white-space:nowrap;">Locked UTC</td><td style="padding:4px 0;font-family:ui-monospace,Menlo,monospace;color:#1B1414;">${escapeHtml(submittedIso)}</td></tr>
        ${
          solveStr !== null
            ? `<tr><td style="padding:4px 12px 4px 0;color:#574A45;white-space:nowrap;">Locked elapsed</td><td style="padding:4px 0;font-family:ui-monospace,Menlo,monospace;color:#1B1414;">${escapeHtml(solveStr)} (${escapeHtml(payload.utcDate ?? "")} UTC, #${payload.round})</td></tr>`
            : ""
        }
        ${
          isVault
            ? `<tr><td style="padding:4px 12px 4px 0;color:#574A45;white-space:nowrap;">Interpretation</td><td style="padding:4px 0;color:#4C3F3B;">${escapeHtml(spec.breachInterpretation)}</td></tr>`
            : ""
        }
        <tr><td style="padding:4px 12px 4px 0;color:#574A45;white-space:nowrap;">Compute (self)</td><td style="padding:4px 0;font-family:ui-monospace,Menlo,monospace;color:#4C3F3B;">${escapeHtml(computeStr)}</td></tr>
        <tr><td style="padding:4px 12px 4px 0;color:#574A45;white-space:nowrap;">Client</td><td style="padding:4px 0;font-family:ui-monospace,Menlo,monospace;color:#4C3F3B;word-break:break-word;">${escapeHtml(payload.clientMeta ?? "not reported")}</td></tr>
        <tr><td style="padding:4px 12px 4px 0;color:#574A45;white-space:nowrap;">Origin</td><td style="padding:4px 0;font-family:ui-monospace,Menlo,monospace;color:#4C3F3B;">${escapeHtml(location)}</td></tr>
        <tr><td style="padding:4px 12px 4px 0;color:#574A45;white-space:nowrap;">Fingerprint</td><td style="padding:4px 0;font-family:ui-monospace,Menlo,monospace;color:#1B1414;">${escapeHtml(fpPrefix)}</td></tr>
      </table>
      <div style="margin-top:14px;padding:10px 12px;background:#F4EFE6;border:1px solid rgba(27,20,20,0.12);border-radius:2px;font-family:ui-monospace,Menlo,monospace;font-size:11.5px;color:#1B1414;word-break:break-all;">
        ${escapeHtml(verifyCmd)}
      </div>
      <div style="margin-top:16px;padding-top:12px;border-top:1px solid rgba(27,20,20,0.12);font-size:13px;">
        <a href="${adminUrl}" style="color:#8A5A19;font-weight:600;">Open /admin review queue</a>
      </div>
    </div>
  </body>
</html>`;

  return { subject, text, html };
}

export async function sendPendingValidationEmail(
  emailBinding: SendEmail | undefined,
  payload: PendingValidationNotificationPayload,
  opts: NotifyEmailOptions = {}
): Promise<void> {
  if (!emailBinding) return;
  if (opts.enabled === false) return;
  const recipient = opts.to?.trim();
  if (!recipient) return;
  const { subject, text, html } = buildPendingValidationEmail(payload, opts);
  try {
    const res = await emailBinding.send({
      from: NOTIFY_FROM,
      to: recipient,
      subject,
      text,
      html,
    });
    console.log(
      JSON.stringify({
        event: "pending_validation_email_sent",
        pendingId: payload.pendingId,
        kind: payload.kind,
        curveId: payload.curveId,
        specialSlug: payload.specialSlug,
        messageId: res?.messageId ?? null,
      })
    );
  } catch (err) {
    console.error(
      JSON.stringify({
        event: "pending_validation_email_error",
        pendingId: payload.pendingId,
        kind: payload.kind,
        curveId: payload.curveId,
        specialSlug: payload.specialSlug,
        error: err instanceof Error ? err.message : String(err),
      })
    );
  }
}
