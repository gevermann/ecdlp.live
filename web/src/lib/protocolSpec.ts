import {
  CLIENT_META_MAX_LEN,
  DRAND_QUICKNET,
  getActiveCurves,
  getActivePairingCurves,
  getActivePrimeCurves,
  H2C_DERIVATION_VERSION,
  isCurveActiveOnDate,
  OFFLINE_VALIDATION_MIN_SECURITY_BITS,
  RFC9380_SPECS,
  SMALL_AND_112_PARAMS,
  type BigIntWeierstrassCurveId,
} from "@worker/curves";
import { FOURQ_COFACTOR, FOURQ_D, FOURQ_G, FOURQ_N, FOURQ_P } from "@worker/fourq";
import { SPECIAL_KEYS } from "@worker/specialKeys";

/**
 * Generates a self-contained, RFC-style Markdown copy of the formal `ecdlp.live-v1`
 * cryptographic protocol specification for the curves active on `utcDate`.
 */
export function buildPlainTextProtocolSpec(
  utcDate: string,
  includeScheduled = false
): string {
  const activeCurves = getActiveCurves(utcDate, includeScheduled);
  const activePrime = getActivePrimeCurves(utcDate, includeScheduled);
  const activePairing = getActivePairingCurves(utcDate, includeScheduled);
  const hasFourQ = isCurveActiveOnDate("fourq", utcDate, includeScheduled);
  const hasEd448 = isCurveActiveOnDate("ed448", utcDate, includeScheduled);
  const hasP521 = isCurveActiveOnDate("p521", utcDate, includeScheduled);

  const activeCustomIds = (
    Object.keys(SMALL_AND_112_PARAMS) as BigIntWeierstrassCurveId[]
  ).filter((id) => isCurveActiveOnDate(id, utcDate, includeScheduled));

  const suiteLines = activeCurves.map((c) => {
    const s = RFC9380_SPECS[c.id];
    return `| ${c.id} | ${c.displayName} | ${s.suiteId} | ${s.rfcSection} | ${s.L} | ${s.zSigned} |`;
  });

  const customParamLines = activeCustomIds.map((id) => {
    const p = SMALL_AND_112_PARAMS[id];
    const hNote = p.h > 1n ? ` (h=0x${p.h.toString(16)})` : "";
    return `- ${id}: p=0x${p.p.toString(16)}, a=0x${p.a.toString(16)}, b=0x${p.b.toString(16)}, n=0x${p.n.toString(16)}${hNote}, G=(0x${p.gx.toString(16)}, 0x${p.gy.toString(16)})`;
  });

  if (hasFourQ) {
    customParamLines.push(
      `- fourq: -x^2 + y^2 = 1 + d*x^2*y^2 over GF(p^2), p=0x${FOURQ_P.toString(16)}, d=(0x${FOURQ_D[0].toString(16)}, 0x${FOURQ_D[1].toString(16)}), N=0x${FOURQ_N.toString(16)} (h=${FOURQ_COFACTOR.toString(10)}), G=((0x${FOURQ_G.x[0].toString(16)}, 0x${FOURQ_G.x[1].toString(16)}), (0x${FOURQ_G.y[0].toString(16)}, 0x${FOURQ_G.y[1].toString(16)}))`
    );
  }

  return [
    "# ecdlp.live Protocol Specification (ecdlp.live-v1)",
    "",
    `- Specification ID: ecdlp.live-v1`,
    `- Derivation Version: ${H2C_DERIVATION_VERSION}`,
    `- Entropy Anchor: League of Entropy drand quicknet (bls-unchained-g1-rfc9380)`,
    `- Bundle Schema: ecdlp.live/offline-verification-bundle/v1`,
    `- Active Curves (${utcDate} UTC): ${activeCurves.length} (${activePrime.length} prime/extension, ${activePairing.length} pairing-friendly) + ${SPECIAL_KEYS.length} Vault keys`,
    "",
    "## 1. Scope, Notation, and Identifiers",
    "",
    "The key words MUST, MUST NOT, SHOULD, and MAY are interpreted as in RFC 2119.",
    "- Byte order: Big-endian (I2OSP) for SEC 1 Weierstrass points, IEEE P1363 ECDSA (r || s), and drand round u64_be; little-endian for RFC 8032 Ed25519/Ed448 and FourQlib encodings.",
    "- Handle grammar: `^[A-Za-z0-9_]{1,15}$` (ASCII, trimmed, case-preserving).",
    `- Client metadata: optional printable ASCII up to ${CLIENT_META_MAX_LEN} chars (control, BiDi, and HTML/shell metacharacters stripped).`,
    "- Hex inputs: even-length ASCII hex (`^(?:0x)?[0-9a-fA-F\\s:]+$`), max 512 chars.",
    "- Activation gate: curves with a `startDate` MUST reject any round whose UTC anchor date precedes `startDate`.",
    "",
    "## 2. Daily drand Beacon Schedule and Verification",
    "",
    `- Chain hash: ${DRAND_QUICKNET.chainHash}`,
    `- Group public key (G2, 96B compressed): ${DRAND_QUICKNET.publicKeyHex}`,
    `- Genesis time: ${DRAND_QUICKNET.genesisTimeSec} (2023-08-23T15:09:27Z), period: ${DRAND_QUICKNET.periodSec}s`,
    `- Earliest contest date: ${DRAND_QUICKNET.minContestDate} (Challenge #1 launch: ${DRAND_QUICKNET.announcementDate})`,
    "",
    "For UTC calendar date YYYY-MM-DD:",
    "```",
    `midnight_utc_sec = floor(Date.UTC(YYYY, MM - 1, DD) / 1000)`,
    `round            = ceil((midnight_utc_sec - ${DRAND_QUICKNET.genesisTimeSec}) / ${DRAND_QUICKNET.periodSec}) + 1`,
    `beacon_time_sec  = ${DRAND_QUICKNET.genesisTimeSec} + (round - 1) * ${DRAND_QUICKNET.periodSec}`,
    "```",
    "",
    "A beacon `(round, randomness_32B, sig_48B)` is valid iff:",
    "1. `randomness_32B == SHA-256(sig_48B)`.",
    "2. `msg = SHA-256(u64_be(round))`.",
    "3. `e(sig_G1, G2) == e(H_G1(msg), group_public_key_G2)` under RFC 9380 DST `BLS_SIG_BLS12381G1_XMD:SHA-256_SSWU_RO_NUL_`.",
    "",
    "## 3. NUMS Public Key Derivation (rfc9380-v1)",
    "",
    "```",
    `h2c_msg = ASCII("ecdlp.live:v1:round:") || ASCII(decimal(round)) || ASCII(":") || randomness_32B`,
    `DST     = ASCII("ECDLP.LIVE-V1-with-") || SUITE_ID`,
    `Q       = RFC9380_hash_to_curve(h2c_msg, DST)   # RO 2-point sum + cofactor clearing [h]P`,
    "```",
    "Verifiers MUST reject if `Q == O` (identity) or `Q == G` (generator). `counter` is always `0`.",
    "",
    "| Curve ID | Name | Suite ID | RFC Section | L (bytes) | Z |",
    "|---|---|---|---|---:|---:|",
    ...suiteLines,
    "",
    "### Custom / Non-NIST Domain Parameters",
    ...customParamLines,
    "",
    "## 4. Canonical Signing Messages",
    "",
    "- Daily curve challenge (UTF-8): `ecdlp.live|v1|<curve_id>|<round>|<handle>`",
    "- The Vault (UTF-8): `ecdlp.live|v1|special|<slug>|<handle>`",
    `- Digest assignment: SHA-256 on all ECDSA curves except P-384 (SHA-384)${hasP521 ? " and P-521 (SHA-512)" : ""}; SHA-512 inside Ed25519${hasFourQ ? " and FourQ SchnorrQ" : ""}${hasEd448 ? "; SHAKE256 (114B output with dom4(0, \"\")) inside Ed448" : ""}.`,
    "",
    "## 5. Wire Formats",
    "",
    "- Weierstrass public keys: SEC 1 v2.0 compressed `02/03 || X` (canonical) or uncompressed `04 || X || Y`.",
    `- Edwards / Q-curve public keys: Ed25519 32B RFC 8032${hasEd448 ? "; Ed448 57B RFC 8032" : ""}${hasFourQ ? "; FourQ 32B canonical FourQlib y0 || y1 (y0, y1 < 2^127 - 1, bit 127 clear, bit 255 = sign bit)" : ""}.`,
    "- ECDSA signatures: fixed-width IEEE P1363 `r || s` (`2 * scalarBytes`). ASN.1 DER MUST be rejected.",
    `- EdDSA${hasFourQ ? " & SchnorrQ" : ""} signatures: 64B Ed25519${hasEd448 ? ", 114B Ed448" : ""}${hasFourQ ? ", 64B FourQ SchnorrQ (R || S)" : ""}.`,
    "",
    "## 6. Verification, Anti-Malleability, and Nonce-Reuse Rules",
    "",
    "- ECDSA: verify `Q` is on-curve and `[n]Q == O` when `h > 1`; enforce `1 <= r < n` and strict low-s `1 <= s <= floor(n / 2)` (high-s `n - s` MUST be rejected); compute `z = bits2int(H(msg), bitlen(n)) mod n`, `u1 = z * s^-1 mod n`, `u2 = r * s^-1 mod n`, `R = [u1]G + [u2]Q != O`, and verify `R.x mod n == r`. Both random and RFC 6979 nonces are accepted.",
    `- Ed25519${hasEd448 ? " / Ed448" : ""}: strict RFC 8032 Section 5.1.7 (\`0 <= S < L\`, canonical encodings for \`R\` and \`A\`, strict prime-order / torsion-free check rejecting small-order and mixed-order points, cofactorless \`[S]B == R + [k]A\`).`,
    ...(hasFourQ
      ? [
          "- FourQ (SchnorrQ): enforce `0 <= S < N`, canonical 32B encodings for `R` and `Q`, prime-order subgroup check on `R` and `Q`, challenge `h = LE(SHA-512(R || Q || msg)[0..32]) mod N`, and cofactorless `[S]G + [h]Q == R`.",
        ]
      : []),
    "- Nonce-reuse rejection (HTTP 409 `reused_nonce`): `nonce_r_hex` (the first half of the normalized signature hex: `r` for ECDSA, `R` for EdDSA/SchnorrQ) MUST be unique per `(curve_id, round)` or Vault `slug` across all published and pending submissions.",
    "",
    "## 7. Scoring, Deduplication, Quarantine, and Breach Alerting",
    "",
    "- Authoritative elapsed time: `solve_ms = max(0, server_received_ms - beacon_time_sec * 1000)`. Optional `compute_ms` (`0 <= compute_ms <= 31_536_000_000`) is self-reported and never overrides ranking.",
    "- Uniqueness: at most one accepted proof per `(curve_id, round, handle)` (exact handle string), per `(curve_id, round, signature_hex)`, and per `(curve_id, round, nonce_r_hex)`.",
    "- Default ledger tiers: curves at `<= 32`-bit effective work (`ECDLP-36`, `ECDLP-52`, `ECDLP-64`, `SS-36`, `SS-52`) surface only the fastest verified proof per day; curves `> 32`-bit retain all proofs.",
    `- Offline validation quarantine (HTTP 202 \`pending_validation\`): mandatory for all curves with \`effectiveSecurityBits >= ${OFFLINE_VALIDATION_MIN_SECURITY_BITS}\`, all curves below the Production Use Line, and all ${SPECIAL_KEYS.length} Vault keys. Locks \`verifiedAtMs\` and \`solveMs\` on receipt, issues an opaque \`receiptToken\`, keeps handle/signature/bundle private, and leaves the global canary upright until independent offline verification and operator approval.`,
    "",
    "## 8. Offline Proof Bundle (ecdlp.live/offline-verification-bundle/v1)",
    "",
    "Published proofs expose `GET /api/proof/<id>/bundle` (daily) and `GET /api/special/proof/<id>/bundle` (Vault) containing `schema`, `derivation`, `publicKeyEncoding`, `drand`, `curve`, and `proof`.",
    "Verify independently offline with zero network requests:",
    "- In-browser zero-network verifier: `https://ecdlp.live/protocol#verify-bundle`",
    "- Rust CLI: `ecdlp-solver verify --bundle ecdlp-proof-<id>.json`",
    "- Zero-dependency Python: `python3 scripts/independent-verify-bundle.py https://ecdlp.live/api/proof/<id>/bundle`",
    "",
    "## 9. Private Bilateral Proofs and Coordinated Disclosure",
    "",
    "Because every daily key `Q` is derived solely from public `drand quicknet` randomness and RFC 9380, `ecdlp.live-v1` supports three method-private disclosure modes:",
    "- Method-private scaling ladders: submitting handle-bound signatures across stepping-stone curves (`ECDLP-96` through `P-160`; `MNT4-126`, `MNT4-298`, `BLS12-256`, `BN254`) publicly proves empirical wall-clock scaling without revealing the private scalar `d`, algorithm, or hardware.",
    `- Publicly timestamped quarantine (HTTP 202 \`pending_validation\`): submissions at \`>= 2^${OFFLINE_VALIDATION_MIN_SECURITY_BITS}\`, below the Production Use Line, or targeting The Vault lock \`verifiedAtMs\` and \`solveMs\` on arrival and issue an opaque \`receiptToken\` while keeping handle, signature, and bundle private until independent offline audit.`,
    "- Zero-server Private Bilateral Proof (under NDA): a researcher who breaks a stepping-stone or production curve (`P-160`, `MNT4-298`, `BN254`, `P-256`, `BLS12-381`) can sign `ecdlp.live|v1|<curve_id>|<round>|<handle>` offline without contacting `ecdlp.live` and deliver a minimal JSON bundle (`schema`, `drand.{round,randomnessHex,signatureHex}`, `curve.id`, `proof.{handle,signatureHex}`) privately to a standards body (NIST, IETF CFRG, Ethereum Foundation) or journal referee for air-gapped verification.",
    "",
  ].join("\n");
}
