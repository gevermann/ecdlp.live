import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { DRAND_QUICKNET, SMALL_AND_112_PARAMS } from "@worker/curves";

interface ProtocolModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onOpenArchitecture?: () => void;
}

export function ProtocolModal({ open, onOpenChange, onOpenArchitecture }: ProtocolModalProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogTitle>Protocol &amp; Verification Spec</DialogTitle>
        <DialogDescription>
          Every daily public key derives deterministically from League of Entropy drand quicknet randomness. No private key is ever generated.
        </DialogDescription>

        <div className="mt-6 space-y-6 text-xs leading-relaxed text-[#5E504C]">
          <section className="space-y-2">
            <h3 className="text-sm font-medium text-[#1B1414]">
              Daily drand quicknet anchor (00:00:00 UTC)
            </h3>
            <p>
              Each UTC day maps to the first quicknet round at or after midnight UTC:
            </p>
            <pre className="rounded-[3px] border border-[#1B1414]/12 bg-[#F4EFE6] p-3 font-mono text-[11px] text-[#1B1414] overflow-x-auto">
{`round = ceil((midnight_utc_sec - ${DRAND_QUICKNET.genesisTimeSec}) / 3) + 1
chain_hash = ${DRAND_QUICKNET.chainHash}
verify: SHA256(sig) == randomness && BLS12_381_G1_Verify(sig, SHA256(u64_be(round)), PK_G2)`}
            </pre>
          </section>

          <section className="space-y-2">
            <h3 className="text-sm font-medium text-[#1B1414]">
              Nothing-up-my-sleeve (NUMS) public key derivation
            </h3>
            <pre className="rounded-[3px] border border-[#1B1414]/12 bg-[#F4EFE6] p-3 font-mono text-[11px] text-[#1B1414] overflow-x-auto">
{`digest = SHA-512("ecdlp.live:v1:keygen:" || curve_id || ":" || round || ":" || randomness_32B || ":" || u32_be(counter))`}
            </pre>
            <p>
              For short-Weierstrass curves (<code className="font-mono text-[#1B1414]">p ≡ 3 mod 4</code>, cofactor 1), we mask the leading bytes, require <code className="font-mono text-[#1B1414]">x &lt; p</code>, test quadratic residuosity, and select even <code className="font-mono text-[#1B1414]">y</code>. For Ed25519 / X25519, we decompress and clear cofactor 8 (<code className="font-mono text-[#1B1414]">Q = [8]P</code>).
            </p>
          </section>

          <section className="space-y-2">
            <h3 className="text-sm font-medium text-[#1B1414]">
              Non-standard &amp; stepping-stone curve parameters
            </h3>
            <div className="overflow-x-auto border-t border-b border-[#1B1414]/12">
              <table className="w-full text-left font-mono text-[11px]">
                <thead>
                  <tr className="border-b border-[#1B1414]/12 text-[#84736D]">
                    <th className="py-2 pr-2 font-normal">Curve</th>
                    <th className="py-2 px-2 font-normal">Prime p</th>
                    <th className="py-2 px-2 font-normal">b</th>
                    <th className="py-2 pl-2 font-normal">Order n</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1B1414]/8 text-[#1B1414]">
                  {(["ecdlp-36", "ecdlp-52", "ecdlp-64", "secp112r1", "p160", "p192"] as const).map((id) => {
                    const c = SMALL_AND_112_PARAMS[id];
                    return (
                      <tr key={id}>
                        <td className="py-2 pr-2 text-[#6D2222] font-medium">{id}</td>
                        <td className="py-2 px-2">0x{c.p.toString(16)}</td>
                        <td className="py-2 px-2">0x{c.b.toString(16)}</td>
                        <td className="py-2 pl-2">0x{c.n.toString(16)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          <section className="space-y-2">
            <h3 className="text-sm font-medium text-[#1B1414]">
              Deterministic signatures &amp; anti-malleability (IETF RFC 6979 &amp; RFC 8032)
            </h3>
            <p>
              All official solvers emit deterministic{" "}
              <strong className="text-[#1B1414]">IETF RFC 6979</strong> ECDSA signatures (HMAC-SHA256 for 36b–256b curves, HMAC-SHA384 for P-384, with FIPS 186-4 <code className="font-mono text-[#1B1414]">bits2int</code> hash truncation) and canonical{" "}
              <strong className="text-[#1B1414]">IETF RFC 8032</strong> Ed25519 signatures. To eliminate signature malleability, both browser and server verifiers enforce:
            </p>
            <ul className="list-disc pl-4 space-y-1 text-[#5E504C]">
              <li>
                <strong className="text-[#1B1414]">Strict low-s on all ECDSA curves:</strong>{" "}
                <code className="font-mono text-[#1B1414]">1 ≤ s ≤ ⌊n/2⌋</code> (high-s mirrors <code className="font-mono text-[#1B1414]">n − s</code> are rejected).
              </li>
              <li>
                <strong className="text-[#1B1414]">Fixed-width IEEE P1363 encoding:</strong>{" "}
                exact <code className="font-mono text-[#1B1414]">r || s</code> bytes only (malleable ASN.1 DER encodings are rejected).
              </li>
              <li>
                <strong className="text-[#1B1414]">Strict Ed25519 verification:</strong>{" "}
                <code className="font-mono text-[#1B1414]">S &lt; L</code>, canonical <code className="font-mono text-[#1B1414]">R</code> point encoding, non-small-order <code className="font-mono text-[#1B1414]">R</code>, and cofactorless RFC 8032 verification.
              </li>
            </ul>
            <pre className="rounded-[3px] border border-[#1B1414]/12 bg-[#F4EFE6] p-3 font-mono text-[11px] text-[#1B1414] overflow-x-auto">
{`Payload:  ecdlp.live|v1|<curve_id>|<round>|<handle>
GET  /api/overview?date=YYYY-MM-DD
GET  /api/curve/<curve_id>?date=YYYY-MM-DD
GET  /api/history?end=YYYY-MM-DD&days=N
GET  /api/hall-of-fame
GET  /api/leaderboard?scope=daily|alltime&curve=all|<curve_id>&date=YYYY-MM-DD
GET  /api/proof/<id>/bundle
POST /api/submissions  { "curve_id", "round", "handle", "signature_hex", "compute_ms"? }`}
            </pre>
          </section>

          {onOpenArchitecture && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#1B1414]/12 pt-4">
              <span className="text-xs text-[#5E504C]">
                Explore the visual elliptic curve guide &amp; algorithm survey (Pollard&apos;s rho, BSGS, Shor&apos;s).
              </span>
              <Button variant="primary" size="sm" onClick={onOpenArchitecture}>
                <span>Algorithms deep dive</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
