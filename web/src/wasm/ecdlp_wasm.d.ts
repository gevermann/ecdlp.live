/* tslint:disable */
/* eslint-disable */

/**
 * Interactive MOV transfer solver for supersingular k=2 curves (`ss-36`, `ss-52`):
 * evaluates the Tate pairing into G_T = mu_r subset F_{p^2}* and runs conjugation-map
 * Pollard's rho in F_{p^2}* with zero per-step inversions.
 */
export class WasmMovSession {
    free(): void;
    [Symbol.dispose](): void;
    constructor(curve_id: string, round: bigint, randomness_hex: string, seed: bigint);
    sign_solution(handle: string, scalar_hex: string): string;
    step_json(rounds: number): string;
    transfer_info_json(): string;
}

export class WasmRhoSession {
    free(): void;
    [Symbol.dispose](): void;
    constructor(curve_id: string, round: bigint, randomness_hex: string, seed: bigint);
    sign_solution(handle: string, scalar_hex: string): string;
    step_json(rounds: number): string;
}

export function derive_pubkey_json(curve_id: string, round: bigint, randomness_hex: string): string;

export function sign_with_scalar_hex(curve_id: string, round: bigint, handle: string, scalar_hex: string): string;

export function verify_signature_json(curve_id: string, round: bigint, randomness_hex: string, handle: string, signature_hex: string): string;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly __wbg_wasmmovsession_free: (a: number, b: number) => void;
    readonly __wbg_wasmrhosession_free: (a: number, b: number) => void;
    readonly derive_pubkey_json: (a: number, b: number, c: bigint, d: number, e: number) => [number, number, number, number];
    readonly sign_with_scalar_hex: (a: number, b: number, c: bigint, d: number, e: number, f: number, g: number) => [number, number, number, number];
    readonly verify_signature_json: (a: number, b: number, c: bigint, d: number, e: number, f: number, g: number, h: number, i: number) => [number, number, number, number];
    readonly wasmmovsession_new: (a: number, b: number, c: bigint, d: number, e: number, f: bigint) => [number, number, number];
    readonly wasmmovsession_sign_solution: (a: number, b: number, c: number, d: number, e: number) => [number, number, number, number];
    readonly wasmmovsession_step_json: (a: number, b: number) => [number, number];
    readonly wasmmovsession_transfer_info_json: (a: number) => [number, number];
    readonly wasmrhosession_new: (a: number, b: number, c: bigint, d: number, e: number, f: bigint) => [number, number, number];
    readonly wasmrhosession_sign_solution: (a: number, b: number, c: number, d: number, e: number) => [number, number, number, number];
    readonly wasmrhosession_step_json: (a: number, b: number) => [number, number];
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __wbindgen_malloc: (a: number, b: number) => number;
    readonly __wbindgen_realloc: (a: number, b: number, c: number, d: number) => number;
    readonly __wbindgen_free: (a: number, b: number, c: number) => void;
    readonly __externref_table_dealloc: (a: number) => void;
    readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
