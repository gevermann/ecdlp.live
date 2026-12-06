import { useCallback, useEffect, useRef, useState } from "react";
import type { CurveId } from "@worker/curves";

export interface ProofAuditEntry {
  status: "checking" | "valid" | "invalid";
  label?: string;
}

export interface VerifiableProofLike {
  id: number;
  curveId: CurveId;
  round: number;
  handle: string;
  signatureHex: string;
  beaconRandomnessHex: string | null;
}

export function useProofAudit() {
  const [auditState, setAuditState] = useState<Record<number, ProofAuditEntry>>({});
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const verifyProof = useCallback(async (entry: VerifiableProofLike) => {
    if (!entry.beaconRandomnessHex) return;
    setAuditState((prev) => ({ ...prev, [entry.id]: { status: "checking" } }));
    try {
      const { checkSignatureInBrowser } = await import("@/lib/crypto");
      const res = await checkSignatureInBrowser(
        entry.curveId,
        entry.round,
        entry.beaconRandomnessHex,
        entry.handle,
        entry.signatureHex
      );
      if (!mountedRef.current) return;
      setAuditState((prev) => ({
        ...prev,
        [entry.id]: {
          status: res.valid ? "valid" : "invalid",
          label: `${res.engineLabel} (${res.checkMs}ms)`,
        },
      }));
    } catch {
      if (!mountedRef.current) return;
      setAuditState((prev) => ({ ...prev, [entry.id]: { status: "invalid" } }));
    }
  }, []);

  return { auditState, verifyProof };
}
