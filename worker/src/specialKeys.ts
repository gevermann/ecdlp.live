import type { CurveId } from "./curves";

export type SpecialKeySlug =
  | "ppot-bn254-tau"
  | "drand-loe-default"
  | "ethereum-kzg-tau"
  | "github-ssh-ed25519"
  | "satoshi-genesis"
  | "bitcoin-dormant-whale-31k"
  | "robinhood-cold-wallet"
  | "dual-ec-p256"
  | "com-dnssec-ksk"
  | "cloudflare-nimbus2027"
  | "digicert-root-g3"
  | "isrg-root-x2";

export type SpecialKeyNature = "operational_key" | "no_private_key";

export interface SpecialKeySpec {
  slug: SpecialKeySlug;
  name: string;
  curveId: Extract<
    CurveId,
    "ed25519" | "secp256k1" | "p256" | "p384" | "bn254" | "bls12-381"
  >;
  year: string;
  keyNature: SpecialKeyNature;
  shortContext: string;
  provenanceSummary: string;
  breachInterpretation: string;
  sourceLabel: string;
  sourceUrl: string;
  verifyCommand: string;
  /** Canonical uncompressed SEC 1 (04||X||Y), compressed SEC 1 (02/03||X), 32B Ed25519, or 48B IETF BLS12-381 G1 hex. */
  rawPublicKeyHex: string;
  /** Optional native protocol encoding (e.g. SSH pubkey, DNSKEY base64, or 48B IETF BLS12-381 G1 hex). */
  nativeEncodingLabel?: string;
  nativeEncodingValue?: string;
}

/**
 * Ordered from easiest to hardest by classical discrete-log difficulty
 * (BN254 ~2^100 -> BLS12-381 ~2^124 -> Ed25519 2^126 -> secp256k1 2^128 [GLV] -> P-256 2^128 -> P-384 2^192),
 * and chronologically within each curve tier.
 */
export const SPECIAL_KEYS: readonly SpecialKeySpec[] = [
  {
    slug: "ppot-bn254-tau",
    name: "Perpetual Powers of Tau [τ]G₁",
    curveId: "bn254",
    year: "2022",
    keyNature: "no_private_key",
    shortContext: "BN254 Groth16 ceremony toxic-waste commitment (80 rounds)",
    provenanceSummary:
      "The first power [τ]G₁ from Ethereum PSE's 80-contribution Perpetual Powers of Tau ceremony (pot28_0080), underpinning Groth16 circuits across Polygon, Semaphore, and Tornado Cash. No honest contributor retained τ.",
    breachInterpretation:
      "Proves either a BN254 break (curve or target-field NFS) or total collusion of all 80 ceremony participants.",
    sourceLabel: "PSE pot28_0080 · ppot_0080_08.ptau · G1[1]",
    sourceUrl: "https://github.com/privacy-scaling-explorations/perpetualpowersoftau",
    verifyCommand:
      "curl -fsS -r 0-255 https://pse-trusted-setup-ppot.s3.eu-central-1.amazonaws.com/pot28_0080/ppot_0080_08.ptau | xxd -p",
    rawPublicKeyHex:
      "04163aecdcf5be147d51e37468e14ee9e017226cb5a4ad2a1e084e30dcbe31bb9b0695f3a270d7619a6deb2bd9377cef551e8f8e311b5933a33f51539e58f17f31",
  },
  {
    slug: "drand-loe-default",
    name: "drand League of Entropy Key",
    curveId: "bls12-381",
    year: "2020",
    keyNature: "operational_key",
    shortContext: "Threshold randomness beacon group key (BLS12-381 G1)",
    provenanceSummary:
      "The distributed threshold public key of the League of Entropy's default drand randomness chain, sister chain to the quicknet beacon that anchors ecdlp.live's daily keys.",
    breachInterpretation:
      "Proves either a BLS12-381 discrete-log break or threshold compromise of the League of Entropy beacon.",
    sourceLabel: "drand chain 8990e7a9…51b2ce · BLS12-381 G1",
    sourceUrl: "https://drand.love/developer/http-api/",
    verifyCommand:
      "curl -fsS https://api.drand.sh/8990e7a9aaed2ffed73dbd7092123d6f289930540d7651336225dc172e51b2ce/info | jq -r '.public_key'",
    rawPublicKeyHex:
      "868f005eb8e6e4ca0a47c8a77ceaa5309a47978a7c71bc5cce96366b5d7a569937c529eeda66c7293784a9402801af31",
    nativeEncodingLabel: "IETF / Zcash 48-byte compressed G1",
    nativeEncodingValue:
      "868f005eb8e6e4ca0a47c8a77ceaa5309a47978a7c71bc5cce96366b5d7a569937c529eeda66c7293784a9402801af31",
  },
  {
    slug: "ethereum-kzg-tau",
    name: "Ethereum KZG Ceremony [τ]G₁",
    curveId: "bls12-381",
    year: "2023",
    keyNature: "no_private_key",
    shortContext: "EIP-4844 proto-danksharding trusted setup (141,416 contributors)",
    provenanceSummary:
      "The commitment [τ]G₁ from Ethereum's KZG Summoning Ceremony for EIP-4844 blob commitments, built by 141,416 independent contributors. No single honest participant retained τ.",
    breachInterpretation:
      "Proves either a BLS12-381 discrete-log break or compromise of all 141,416 ceremony contributions.",
    sourceLabel: "ethereum/consensus-specs · trusted_setup_4096.json · g1_monomial[1]",
    sourceUrl: "https://ceremony.ethereum.org/",
    verifyCommand:
      "curl -fsS https://raw.githubusercontent.com/ethereum/consensus-specs/master/presets/mainnet/trusted_setups/trusted_setup_4096.json | jq -r '.g1_monomial[1]'",
    rawPublicKeyHex:
      "ad3eb50121139aa34db1d545093ac9374ab7bca2c0f3bf28e27c8dcd8fc7cb42d25926fc0c97b336e9f0fb35e5a04c81",
    nativeEncodingLabel: "IETF / Zcash 48-byte compressed G1",
    nativeEncodingValue:
      "0xad3eb50121139aa34db1d545093ac9374ab7bca2c0f3bf28e27c8dcd8fc7cb42d25926fc0c97b336e9f0fb35e5a04c81",
  },
  {
    slug: "github-ssh-ed25519",
    name: "GitHub SSH Host Key",
    curveId: "ed25519",
    year: "2023",
    keyNature: "operational_key",
    shortContext: "github.com Ed25519 host identity (rotated March 2023)",
    provenanceSummary:
      "The Ed25519 SSH host key serving git@github.com, rotated after GitHub's March 2023 RSA key exposure. A valid signature proves an Ed25519 break or host key compromise.",
    breachInterpretation:
      "Proves either an Ed25519 discrete-log break or compromise of GitHub's SSH host key.",
    sourceLabel: "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOMq…GKJl",
    sourceUrl:
      "https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/githubs-ssh-key-fingerprints",
    verifyCommand:
      "curl -fsS https://api.github.com/meta | jq -r '.ssh_keys[] | select(startswith(\"ssh-ed25519\"))'",
    rawPublicKeyHex:
      "e32aaa7915ceb9b449d1ba50ea2a28bb1a6e01f90bda245a2d1d87697d18a265",
    nativeEncodingLabel: "OpenSSH public key",
    nativeEncodingValue:
      "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOMqqnkVzrm0SdG6UOoqKLsabgH5C9okWi0dh2l9GKJl",
  },
  {
    slug: "satoshi-genesis",
    name: "Satoshi Genesis Block #0",
    curveId: "secp256k1",
    year: "2009",
    keyNature: "operational_key",
    shortContext: "Bitcoin Block #0 coinbase (50 BTC, unspendable)",
    provenanceSummary:
      "The public key embedded in Bitcoin's January 3, 2009 genesis coinbase output. A valid signature proves either a secp256k1 break or direct possession of Satoshi Nakamoto's original key.",
    breachInterpretation:
      "Proves either a secp256k1 discrete-log break or direct possession of Satoshi's Genesis private key.",
    sourceLabel: "Bitcoin Block #0 · tx 4a5e1e4b…deda33b",
    sourceUrl: "https://github.com/bitcoin/bitcoin/blob/master/src/kernel/chainparams.cpp",
    verifyCommand:
      "curl -fsS https://blockstream.info/api/tx/4a5e1e4baab89f3a32518a88c31bc87f618f76673e2cc77ab2127b7afdeda33b | jq -r '.vout[0].scriptpubkey'",
    rawPublicKeyHex:
      "04678afdb0fe5548271967f1a67130b7105cd6a828e03909a67962e0ea1f61deb649f6bc3f4cef38c4f35504e51ec112de5c384df7ba0b8d578a4c702b6bf11d5f",
  },
  {
    slug: "bitcoin-dormant-whale-31k",
    name: "31,000 BTC Dormant Whale",
    curveId: "secp256k1",
    year: "2010",
    keyNature: "operational_key",
    shortContext: "Largest unmoved whale with an exposed pubkey (12ib7…N1dr)",
    provenanceSummary:
      "Bitcoin address 12ib7dApVFvg82TXKycWBNpN8kFyiAN1dr holds 31,000 BTC untouched since July 24, 2010. Larger dormant wallets (like the 79,957 BTC Mt. Gox 1Feex address or James Howells' 8,000 BTC landfill drive) have never spent an output, so their raw public keys stay hidden behind a hash. Because this 2010 whale spent four times before going silent, its uncompressed secp256k1 key sits permanently exposed on-chain.",
    breachInterpretation:
      "Proves either a secp256k1 discrete-log break or possession of a dormant 2010 whale key holding 31,000 BTC.",
    sourceLabel: "Bitcoin 12ib7…N1dr · last spend tx 134f4f74…a4a2b8",
    sourceUrl: "https://blockstream.info/address/12ib7dApVFvg82TXKycWBNpN8kFyiAN1dr",
    verifyCommand:
      "curl -fsS https://blockstream.info/api/tx/134f4f74abb354c7e402004e0c4e01c1aa85b10632e5ac26209cb4d695a4a2b8 | jq -r '.vin[0].scriptsig_asm | split(\" \")[-1]'",
    rawPublicKeyHex:
      "04d6597d465408e6e11264c116dd98b539740e802dc756d7eb88741696e20dfe7d3588695d2e7ad23cbf0aa056d42afada63036d66a1d9b97070dd6bc0c87ceb0d",
    nativeEncodingLabel: "Bitcoin P2PKH address (HASH160 of uncompressed Q)",
    nativeEncodingValue: "12ib7dApVFvg82TXKycWBNpN8kFyiAN1dr",
  },
  {
    slug: "robinhood-cold-wallet",
    name: "Robinhood Cold Wallet",
    curveId: "secp256k1",
    year: "2023",
    keyNature: "operational_key",
    shortContext: "Single-key ~140,850 BTC wallet with exposed pubkey (bc1ql49…59v2)",
    provenanceSummary:
      "Bitcoin SegWit address bc1ql49ydapnjafl5t2cp9zqpjwe6pdgmxy98859v2, attributed to Robinhood's cold storage since May 2023, holds roughly 140,850 BTC under a single P2WPKH key rather than an on-chain multisig script. Because the address has reused the same key across hundreds of outbound spends, its 33-byte compressed secp256k1 public key sits permanently exposed on-chain in transaction witnesses.",
    breachInterpretation:
      "Proves either a secp256k1 discrete-log break or compromise of Robinhood's ~140,850 BTC cold wallet key.",
    sourceLabel: "Bitcoin bc1ql49…59v2 · witness tx 7ba962a9…4e16fce",
    sourceUrl: "https://blockstream.info/address/bc1ql49ydapnjafl5t2cp9zqpjwe6pdgmxy98859v2",
    verifyCommand:
      "curl -fsS https://blockstream.info/api/tx/7ba962a9cfd82f561f52be1234f2613ab9c276d6c9813c1e7ec474ba04e16fce | jq -r '.vin[0].witness[1]'",
    rawPublicKeyHex:
      "03ef77c7307b52970194bb6ae0189b87d2b4811b59ad6203a5f0724f5df2f6c4a7",
    nativeEncodingLabel: "Bitcoin P2WPKH address (HASH160 of compressed Q)",
    nativeEncodingValue: "bc1ql49ydapnjafl5t2cp9zqpjwe6pdgmxy98859v2",
  },
  {
    slug: "dual-ec-p256",
    name: "Dual_EC_DRBG point Q",
    curveId: "p256",
    year: "2006",
    keyNature: "no_private_key",
    shortContext: "NIST SP 800-90A suspected kleptographic backdoor point",
    provenanceSummary:
      "The unexplained secondary generator Q published in NIST SP 800-90A (withdrawn in 2014). A valid signature exposes the discrete logarithm d where Q = [d]G, proving either a P-256 break or the suspected Dual_EC trapdoor.",
    breachInterpretation:
      "Proves either a P-256 discrete-log break or knowledge of the suspected Dual_EC_DRBG trapdoor scalar.",
    sourceLabel: "NIST SP 800-90A Appendix A.1.1 (2006)",
    sourceUrl: "https://csrc.nist.gov/pubs/sp/800/90/a/final",
    verifyCommand:
      "printf '%s\\n' 'Qx = c97445f45cdef9f0d3e05e1e585fc297235b82b5be8ff3efca67c59852018192' 'Qy = b28ef557ba31dfcbdd21ac46e2a91e3c304f44cb87058ada2cb815151e610046'",
    rawPublicKeyHex:
      "04c97445f45cdef9f0d3e05e1e585fc297235b82b5be8ff3efca67c59852018192b28ef557ba31dfcbdd21ac46e2a91e3c304f44cb87058ada2cb815151e610046",
  },
  {
    slug: "com-dnssec-ksk",
    name: ".com DNSSEC KSK",
    curveId: "p256",
    year: "2023",
    keyNature: "operational_key",
    shortContext: "Highest ECDSA key in the DNSSEC hierarchy (tag 19718)",
    provenanceSummary:
      "Verisign's active ECDSAP256SHA256 Key Signing Key for .com (the DNS root still signs with RSA, making .com the highest elliptic-curve anchor in DNSSEC). A valid signature proves a P-256 break or HSM key compromise.",
    breachInterpretation:
      "Proves either a P-256 discrete-log break or compromise of the active .com DNSSEC KSK.",
    sourceLabel: "DNSKEY com · flags 257 · alg 13 · key tag 19718",
    sourceUrl: "https://dnsviz.net/d/com/dnssec/",
    verifyCommand:
      "dig +short DNSKEY com | awk '$1==257 && $3==13 {print $4$5}' | base64 -d | xxd -p -c 64",
    rawPublicKeyHex:
      "04b71f0465101ddbe2bf0c9455d12fa16c1cda44f4bf1ba2553418ad1f3aa9b06973f21b84eb532cf4035ee8d4832ca26d89306a7d32560c0cb0129d450ac10835",
    nativeEncodingLabel: "DNSKEY base64 (flags 257, alg 13, tag 19718)",
    nativeEncodingValue:
      "tx8EZRAd2+K/DJRV0S+hbBzaRPS/G6JVNBitHzqpsGlz8huE61Ms9ANe6NSDLKJtiTBqfTJWDAywEp1FCsEINQ==",
  },
  {
    slug: "cloudflare-nimbus2027",
    name: "Cloudflare Nimbus2027 CT Log",
    curveId: "p256",
    year: "2025",
    keyNature: "operational_key",
    shortContext: "Browser-trusted Certificate Transparency log (2027 shard)",
    provenanceSummary:
      "Cloudflare's browser-trusted Certificate Transparency log for 2027 TLS certificates, active in Chrome's CT log list since November 2025. A valid signature proves a P-256 break or log key compromise, allowing forged Signed Certificate Timestamps.",
    breachInterpretation:
      "Proves either a P-256 discrete-log break or compromise of Cloudflare's Nimbus2027 CT log key.",
    sourceLabel: "Chrome CT log_list v3 · log_id TGPcmOWc…zBviY=",
    sourceUrl: "https://www.gstatic.com/ct/log_list/v3/log_list.json",
    verifyCommand:
      "curl -fsS https://www.gstatic.com/ct/log_list/v3/log_list.json | jq -r '.operators[].logs[] | select(.description==\"Cloudflare Nimbus2027\") | .key' | base64 -d | tail -c 65 | xxd -p -c 65",
    rawPublicKeyHex:
      "0462377f8c4d04a0084d05b7dc361ad36fb174c75d0a64af2bd920e3c7519d8c9ef9849ac7c7638243e0574635e2f9cce8444375bb48fd71697c77a3a83cc3e881",
    nativeEncodingLabel: "SPKI DER base64 (Log ID TGPcmOWcHauI9h6KPd6uj6tEozd7X5uUw/uhnPzBviY=)",
    nativeEncodingValue:
      "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEYjd/jE0EoAhNBbfcNhrTb7F0x10KZK8r2SDjx1GdjJ75hJrHx2OCQ+BXRjXi+czoREN1u0j9cWl8d6OoPMPogQ==",
  },
  {
    slug: "digicert-root-g3",
    name: "DigiCert Global Root G3",
    curveId: "p384",
    year: "2013",
    keyNature: "operational_key",
    shortContext: "Web PKI ECC root CA (valid through 2038)",
    provenanceSummary:
      "One of the oldest widely trusted P-384 root CAs in the Web PKI, issued in 2013. A valid signature proves a P-384 break or offline root CA key compromise.",
    breachInterpretation:
      "Proves either a P-384 discrete-log break or compromise of the DigiCert Global Root G3 CA key.",
    sourceLabel: "X.509 SHA-256 31:AD:66:48…67:31:D0",
    sourceUrl: "https://www.digicert.com/kb/digicert-root-certificates.htm",
    verifyCommand:
      "curl -fsS https://cacerts.digicert.com/DigiCertGlobalRootG3.crt.pem | openssl x509 -pubkey -noout | openssl pkey -pubin -text -noout",
    rawPublicKeyHex:
      "04dda7d9bb8ab80bfb0b7f21d2f0bebe73f3335d1abc34eadec69bbcd095f6f0ccd00bba615b51467e9e2d9fee8e630c17ec0770f5cf842e40839ce83f416d3badd3a4145936789d0343ee10136c72deae88a7a16bb543ce67dc23ff031ca3e23e",
    nativeEncodingLabel: "X.509 certificate SHA-256",
    nativeEncodingValue:
      "31:AD:66:48:F8:10:41:38:C7:38:F3:9E:A4:32:01:33:39:3E:3A:18:CC:02:29:6E:F9:7C:2A:C9:EF:67:31:D0",
  },
  {
    slug: "isrg-root-x2",
    name: "ISRG Root X2",
    curveId: "p384",
    year: "2020",
    keyNature: "operational_key",
    shortContext: "Let's Encrypt ECC root certificate authority",
    provenanceSummary:
      "Let's Encrypt's P-384 root certificate authority trusted across browsers and operating systems. A valid signature proves a P-384 break or offline root CA key compromise.",
    breachInterpretation:
      "Proves either a P-384 discrete-log break or compromise of the ISRG Root X2 CA key.",
    sourceLabel: "X.509 SHA-256 69:72:9B:8E…CB:14:70",
    sourceUrl: "https://letsencrypt.org/certificates/",
    verifyCommand:
      "curl -fsS https://letsencrypt.org/certs/isrg-root-x2.pem | openssl x509 -pubkey -noout | openssl pkey -pubin -text -noout",
    rawPublicKeyHex:
      "04cd9bd59f80830aec094af3164a3e5ccf77acde67050d1d07b6dc16fb5a8b14dbe27160c4ba459511898eea06dff72a161ca4b9c5c532e003e01e8218388bd745d80a6a6ee60077fb02517d22d80a6e9a5b77dff0fa41ec39dc75ca68070c1fea",
    nativeEncodingLabel: "X.509 certificate SHA-256",
    nativeEncodingValue:
      "69:72:9B:8E:15:A8:6E:FC:17:7A:57:AF:B7:17:1D:FC:64:AD:D2:8C:2F:CA:8C:F1:50:7E:34:45:3C:CB:14:70",
  },
] as const;

const SPECIAL_KEY_BY_SLUG = new Map<SpecialKeySlug, SpecialKeySpec>(
  SPECIAL_KEYS.map((k) => [k.slug, k])
);

export function isSpecialKeySlug(value: string): value is SpecialKeySlug {
  return SPECIAL_KEY_BY_SLUG.has(value as SpecialKeySlug);
}

export function getSpecialKeySpec(slug: SpecialKeySlug): SpecialKeySpec {
  const spec = SPECIAL_KEY_BY_SLUG.get(slug);
  if (!spec) {
    throw new Error(`Unknown special key slug: ${slug}`);
  }
  return spec;
}

/**
 * Canonical domain-separated message signed for Famous Public Key challenges.
 * Cannot be replayed on Bitcoin, TLS, DNSSEC, SSH, or drand.
 */
export function specialCanonicalMessage(slug: SpecialKeySlug, handle: string): string {
  return `ecdlp.live|v1|special|${slug}|${handle}`;
}

/**
 * Every Vault (Famous Public Key) submission enters offline validation quarantine
 * before publishing or flipping the global canary.
 */
export function requiresSpecialOfflineValidation(_slug: SpecialKeySlug): boolean {
  return true;
}
