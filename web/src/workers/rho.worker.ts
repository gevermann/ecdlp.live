import initWasm, { WasmRhoSession } from "../wasm/ecdlp_wasm";

export interface RhoStartMessage {
  type: "start";
  curveId: string;
  round: number;
  randomnessHex: string;
  handle: string;
  seed: number;
}

export interface RhoStopMessage {
  type: "stop";
}

export type RhoWorkerInbound = RhoStartMessage | RhoStopMessage;

export interface RhoWorkerOutbound {
  type: "progress" | "solved" | "error";
  ops: number;
  dpCount: number;
  elapsedMs: number;
  opsPerSec: number;
  samples: [number, number, number][];
  collisionPoint?: [number, number] | null;
  scalarHex?: string;
  signatureHex?: string;
  error?: string;
}

let wasmInitialized = false;
let cancelled = false;

self.onmessage = async (event: MessageEvent<RhoWorkerInbound>) => {
  const msg = event.data;
  if (msg.type === "stop") {
    cancelled = true;
    return;
  }

  if (msg.type === "start") {
    cancelled = false;
    try {
      if (!wasmInitialized) {
        await initWasm();
        wasmInitialized = true;
      }

      const session = new WasmRhoSession(
        msg.curveId,
        BigInt(msg.round),
        msg.randomnessHex,
        BigInt(msg.seed >>> 0)
      );

      const startMs = performance.now();
      // 160 batched steps * 32 walks = 5,120 EC additions per UI frame (~15-30ms in WASM)
      const batchRounds = 160;

      const loop = () => {
        if (cancelled) {
          session.free();
          return;
        }
        try {
          const tick = JSON.parse(session.step_json(batchRounds)) as {
            ops: number;
            dp_count: number;
            found: boolean;
            scalar_hex: string | null;
            samples: [number, number, number][];
            collision_point: [number, number] | null;
          };
          const elapsedMs = Math.max(1, performance.now() - startMs);
          const opsPerSec = Math.round((tick.ops / elapsedMs) * 1000);

          if (tick.found && tick.scalar_hex) {
            const safeHandle = msg.handle.trim() || "browser_anon";
            const signatureHex = session.sign_solution(safeHandle, tick.scalar_hex);
            session.free();
            const out: RhoWorkerOutbound = {
              type: "solved",
              ops: tick.ops,
              dpCount: tick.dp_count,
              elapsedMs: Math.round(elapsedMs),
              opsPerSec,
              samples: tick.samples,
              collisionPoint: tick.collision_point,
              scalarHex: tick.scalar_hex,
              signatureHex,
            };
            self.postMessage(out);
            return;
          }

          const out: RhoWorkerOutbound = {
            type: "progress",
            ops: tick.ops,
            dpCount: tick.dp_count,
            elapsedMs: Math.round(elapsedMs),
            opsPerSec,
            samples: tick.samples,
            collisionPoint: null,
          };
          self.postMessage(out);
          setTimeout(loop, 0);
        } catch (err) {
          session.free();
          const out: RhoWorkerOutbound = {
            type: "error",
            ops: 0,
            dpCount: 0,
            elapsedMs: Math.round(performance.now() - startMs),
            opsPerSec: 0,
            samples: [],
            error: err instanceof Error ? err.message : String(err),
          };
          self.postMessage(out);
        }
      };

      loop();
    } catch (err) {
      const out: RhoWorkerOutbound = {
        type: "error",
        ops: 0,
        dpCount: 0,
        elapsedMs: 0,
        opsPerSec: 0,
        samples: [],
        error: err instanceof Error ? err.message : String(err),
      };
      self.postMessage(out);
    }
  }
};
