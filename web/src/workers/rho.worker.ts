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
      // 32 batched steps * 128 walks = 4,096 EC additions per time-budgeted slice (~28ms/frame via MessageChannel)
      const sliceRounds = 32;
      const frameBudgetMs = 28;
      const yieldChannel = new MessageChannel();

      const cleanup = () => {
        yieldChannel.port1.onmessage = null;
        yieldChannel.port1.close();
        yieldChannel.port2.close();
        session.free();
      };

      const loop = () => {
        if (cancelled) {
          cleanup();
          return;
        }
        try {
          const sliceStart = performance.now();
          let lastTick: {
            ops: number;
            dp_count: number;
            found: boolean;
            scalar_hex: string | null;
            samples: [number, number, number][];
            collision_point: [number, number] | null;
          } | null = null;
          let allSamples: [number, number, number][] = [];

          do {
            const tick = JSON.parse(session.step_json(sliceRounds)) as {
              ops: number;
              dp_count: number;
              found: boolean;
              scalar_hex: string | null;
              samples: [number, number, number][];
              collision_point: [number, number] | null;
            };
            lastTick = tick;
            if (allSamples.length < 96 && tick.samples.length > 0) {
              allSamples = allSamples.concat(tick.samples.slice(0, 96 - allSamples.length));
            }
            if (tick.found && tick.scalar_hex) {
              const elapsedMs = Math.max(1, performance.now() - startMs);
              const opsPerSec = Math.round((tick.ops / elapsedMs) * 1000);
              const safeHandle = msg.handle.trim() || "anon_solver";
              const signatureHex = session.sign_solution(safeHandle, tick.scalar_hex);
              cleanup();
              const out: RhoWorkerOutbound = {
                type: "solved",
                ops: tick.ops,
                dpCount: tick.dp_count,
                elapsedMs: Math.round(elapsedMs),
                opsPerSec,
                samples: allSamples,
                collisionPoint: tick.collision_point,
                scalarHex: tick.scalar_hex,
                signatureHex,
              };
              self.postMessage(out);
              return;
            }
          } while (!cancelled && performance.now() - sliceStart < frameBudgetMs);

          if (cancelled) {
            cleanup();
            return;
          }

          if (lastTick) {
            const elapsedMs = Math.max(1, performance.now() - startMs);
            const opsPerSec = Math.round((lastTick.ops / elapsedMs) * 1000);
            const out: RhoWorkerOutbound = {
              type: "progress",
              ops: lastTick.ops,
              dpCount: lastTick.dp_count,
              elapsedMs: Math.round(elapsedMs),
              opsPerSec,
              samples: allSamples,
              collisionPoint: null,
            };
            self.postMessage(out);
          }
          yieldChannel.port2.postMessage(null);
        } catch (err) {
          cleanup();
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

      yieldChannel.port1.onmessage = loop;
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
