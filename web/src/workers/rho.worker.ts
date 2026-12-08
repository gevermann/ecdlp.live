import initWasm, { WasmMovSession, WasmRhoSession } from "../wasm/ecdlp_wasm";

export type SolverMode = "rho" | "mov";

export interface MovTransferTelemetry {
  gReHex: string;
  gImHex: string;
  hReHex: string;
  hImHex: string;
  bilinearityOk: boolean;
  transferMs: number;
}

export interface RhoStartMessage {
  type: "start";
  curveId: string;
  round: number;
  randomnessHex: string;
  handle: string;
  seed: number;
  mode?: SolverMode;
}

export interface RhoStopMessage {
  type: "stop";
}

export type RhoWorkerInbound = RhoStartMessage | RhoStopMessage;

export interface RhoWorkerOutbound {
  type: "progress" | "solved" | "error";
  mode?: SolverMode;
  ops: number;
  dpCount: number;
  elapsedMs: number;
  opsPerSec: number;
  samples: [number, number, number][];
  collisionPoint?: [number, number] | null;
  transferInfo?: MovTransferTelemetry | null;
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
    const mode: SolverMode = msg.mode ?? "rho";
    try {
      if (!wasmInitialized) {
        await initWasm();
        wasmInitialized = true;
      }

      const initStartMs = performance.now();
      let rhoSession: WasmRhoSession | null = null;
      let movSession: WasmMovSession | null = null;
      let transferInfo: MovTransferTelemetry | null = null;

      if (mode === "mov") {
        movSession = new WasmMovSession(
          msg.curveId,
          BigInt(msg.round),
          msg.randomnessHex,
          BigInt(msg.seed >>> 0)
        );
        const rawInfo = JSON.parse(movSession.transfer_info_json()) as {
          g_re_hex: string;
          g_im_hex: string;
          h_re_hex: string;
          h_im_hex: string;
          bilinearity_ok: boolean;
        };
        transferInfo = {
          gReHex: rawInfo.g_re_hex,
          gImHex: rawInfo.g_im_hex,
          hReHex: rawInfo.h_re_hex,
          hImHex: rawInfo.h_im_hex,
          bilinearityOk: Boolean(rawInfo.bilinearity_ok),
          transferMs: Math.max(0.1, Number((performance.now() - initStartMs).toFixed(2))),
        };
      } else {
        rhoSession = new WasmRhoSession(
          msg.curveId,
          BigInt(msg.round),
          msg.randomnessHex,
          BigInt(msg.seed >>> 0)
        );
      }

      const startMs = performance.now();
      // 32 batched steps * (128 G1 walks or 64 GT walks) per time-budgeted slice (~28ms/frame via MessageChannel)
      const sliceRounds = mode === "mov" ? 64 : 32;
      const frameBudgetMs = 28;
      const yieldChannel = new MessageChannel();

      const cleanup = () => {
        yieldChannel.port1.onmessage = null;
        yieldChannel.port1.close();
        yieldChannel.port2.close();
        rhoSession?.free();
        movSession?.free();
        rhoSession = null;
        movSession = null;
      };

      const stepJson = (rounds: number) =>
        movSession ? movSession.step_json(rounds) : rhoSession!.step_json(rounds);

      const signSolution = (safeHandle: string, scalarHex: string) =>
        movSession
          ? movSession.sign_solution(safeHandle, scalarHex)
          : rhoSession!.sign_solution(safeHandle, scalarHex);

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
            const tick = JSON.parse(stepJson(sliceRounds)) as {
              ops: number;
              dp_count: number;
              found: boolean;
              scalar_hex: string | null;
              samples: [number, number, number][];
              collision_point: [number, number] | null;
            };
            lastTick = tick;
            if (allSamples.length < 240 && tick.samples.length > 0) {
              allSamples = allSamples.concat(tick.samples.slice(0, 240 - allSamples.length));
            }
            if (tick.found && tick.scalar_hex) {
              const elapsedMs = Math.max(1, performance.now() - startMs);
              const opsPerSec = Math.round((tick.ops / elapsedMs) * 1000);
              const safeHandle = msg.handle.trim() || "anon_solver";
              const signatureHex = signSolution(safeHandle, tick.scalar_hex);
              cleanup();
              const out: RhoWorkerOutbound = {
                type: "solved",
                mode,
                ops: tick.ops,
                dpCount: tick.dp_count,
                elapsedMs: Math.round(elapsedMs),
                opsPerSec,
                samples: allSamples,
                collisionPoint: tick.collision_point,
                transferInfo,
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
              mode,
              ops: lastTick.ops,
              dpCount: lastTick.dp_count,
              elapsedMs: Math.round(elapsedMs),
              opsPerSec,
              samples: allSamples,
              collisionPoint: null,
              transferInfo,
            };
            self.postMessage(out);
          }
          yieldChannel.port2.postMessage(null);
        } catch (err) {
          cleanup();
          const out: RhoWorkerOutbound = {
            type: "error",
            mode,
            ops: 0,
            dpCount: 0,
            elapsedMs: Math.round(performance.now() - startMs),
            opsPerSec: 0,
            samples: [],
            transferInfo,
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
        mode,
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
