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
        <DialogTitle>ecdlp.live Protocol &amp; Cryptographic Transparency</DialogTitle>
        <DialogDescription>
          Every challenge public key is derived deterministically from a League of Entropy drand quicknet beacon. No private key is ever generated.
        </DialogDescription>

        <div className="mt-5 space-y-5 text-xs leading-relaxed text-[#9CA9A0]">
          <section className="space-y-1.5">
            <h3 className="text-sm font-semibold text-[#EEF2ED]">
              1. Daily drand quicknet Anchor (00:00:00 UTC)
            </h3>
            <p>
              Each UTC day <code className="font-mono text-[#EEF2ED]">YYYY-MM-DD</code> anchors to the first{" "}
              <code className="font-mono text-[#EEF2ED]">drand quicknet</code> round emitted at or after{" "}
              <code className="font-mono text-[#EEF2ED]">00:00:00 UTC</code>:
            </p>
            <pre className="rounded-[2px] border border-[#232B27] bg-[#070809] p-2.5 font-mono text-[11px] text-[#EEF2ED] overflow-x-auto">
{`round = ceil((midnight_utc_sec - ${DRAND_QUICKNET.genesisTimeSec}) / 3) + 1
chain_hash = ${DRAND_QUICKNET.chainHash}
verify: SHA256(sig) == randomness && BLS12_381_G1_Verify(sig, SHA256(u64_be(round)), PK_G2)`}
            </pre>
            <p>
              Both your browser and the Cloudflare Worker independently verify the BLS12-381 pairing signature. Historical daily rounds remain open indefinitely so multi-day breaks on larger curves are always scored accurately (<code className="font-mono text-[#EEF2ED]">verified_at - beacon_time</code>).
            </p>
          </section>

          <section className="space-y-1.5">
            <h3 className="text-sm font-semibold text-[#EEF2ED]">
              2. Nothing-Up-My-Sleeve (NUMS) Key Derivation
            </h3>
            <p>
              For <code className="font-mono text-[#EEF2ED]">counter = 0, 1, 2, …</code> we compute:
            </p>
            <pre className="rounded-[2px] border border-[#232B27] bg-[#070809] p-2.5 font-mono text-[11px] text-[#EEF2ED] overflow-x-auto">
{`digest = SHA-512("ecdlp.live:v1:keygen:" || curve_id || ":" || round || ":" || randomness_32B || ":" || u32_be(counter))`}
            </pre>
            <p>
              For short-Weierstrass curves (all prime-order with <code className="font-mono text-[#EEF2ED]">p ≡ 3 (mod 4)</code>, cofactor 1), we take the first <code className="font-mono text-[#EEF2ED]">ceil(bits/8)</code> bytes masked to <code className="font-mono text-[#EEF2ED]">bits</code>, require <code className="font-mono text-[#EEF2ED]">x &lt; p</code>, test whether <code className="font-mono text-[#EEF2ED]">x³ + ax + b</code> is a quadratic residue mod <code className="font-mono text-[#EEF2ED]">p</code>, and pick the canonical even <code className="font-mono text-[#EEF2ED]">y</code>. For <code className="font-mono text-[#EEF2ED]">Ed25519 / X25519</code>, we decompress <code className="font-mono text-[#EEF2ED]">digest[0..32]</code> (clearing bit 255) and multiply by cofactor 8 to land strictly in the prime-order subgroup, displaying both Ed25519 compressed bytes and the birationally equivalent X25519 Montgomery u-coordinate.
            </p>
          </section>

          <section className="space-y-1.5">
            <h3 className="text-sm font-semibold text-[#EEF2ED]">
              3. Playable Ladder Curve Constants (y² = x³ − 3x + b mod p)
            </h3>
            <div className="overflow-x-auto rounded-[2px] border border-[#232B27] bg-[#070809]">
              <table className="w-full text-left font-mono text-[11px]">
                <thead>
                  <tr className="border-b border-[#232B27] text-[#69776E]">
                    <th className="p-2">Curve</th>
                    <th className="p-2">Prime p</th>
                    <th className="p-2">b</th>
                    <th className="p-2">Order n</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1D2420] text-[#EEF2ED]">
                  {(["ecdlp-36", "ecdlp-52", "ecdlp-64", "secp112r1", "p192"] as const).map((id) => {
                    const c = SMALL_AND_112_PARAMS[id];
                    return (
                      <tr key={id}>
                        <td className="p-2 text-[#B8FF00]">{id}</td>
                        <td className="p-2">0x{c.p.toString(16)}</td>
                        <td className="p-2">0x{c.b.toString(16)}</td>
                        <td className="p-2">0x{c.n.toString(16)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          <section className="space-y-1.5">
            <h3 className="text-sm font-semibold text-[#EEF2ED]">
              4. Canonical Proof Payload &amp; REST API
            </h3>
            <pre className="rounded-[2px] border border-[#232B27] bg-[#070809] p-2.5 font-mono text-[11px] text-[#EEF2ED] overflow-x-auto">
{`Payload:  ecdlp.live|v1|<curve_id>|<round>|<handle>
GET  /api/overview?date=YYYY-MM-DD
GET  /api/curve/<curve_id>?date=YYYY-MM-DD
GET  /api/leaderboard?scope=daily|alltime&curve=all|<curve_id>&date=YYYY-MM-DD
GET  /api/proof/<id>/bundle   (self-contained offline verification JSON)
POST /api/submissions  { "curve_id", "round", "handle", "signature_hex", "compute_ms"? }`}
            </pre>
            <p>
              Signing a handle-bound payload proves discrete-log recovery in zero knowledge without exposing the recovered private scalar <code className="font-mono text-[#EEF2ED]">d</code>, preventing network front-running and allowing every solver to race on the same daily challenge.
            </p>
          </section>

          {onOpenArchitecture && (
            <div className="flex items-center justify-between gap-3 border-t border-[#232B27] pt-4">
              <span className="text-xs text-[#9CA9A0]">
                Want component guarantees, threat model, and an interactive visual ECDLP tutorial?
              </span>
              <Button variant="primary" size="sm" onClick={onOpenArchitecture}>
                <span>Open Design &amp; ECDLP Guide</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
