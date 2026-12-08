import fs from "node:fs";
import path from "node:path";
import { defineConfig, type Plugin } from "vitest/config";
import react from "@vitejs/plugin-react";

/**
 * Mirrors Wrangler's native `.wasm` WebAssembly.Module import inside Node/Vitest
 * so edge WASM renderers (e.g. @resvg/resvg-wasm) run the exact same codepath in tests.
 */
function wasmModulePlugin(): Plugin {
  const virtualMap = new Map<string, string>();
  return {
    name: "vitest-wasm-module",
    enforce: "pre",
    resolveId(source, importer) {
      const clean = source.split("?")[0];
      if (!clean.endsWith(".wasm")) return null;
      const resolved =
        clean.startsWith(".") && importer
          ? path.resolve(path.dirname(importer), clean)
          : path.resolve(__dirname, "node_modules", clean);
      const virtualId = path.resolve(
        __dirname,
        "worker/src/__vitest_wasm_" + Buffer.from(resolved).toString("hex").slice(0, 16) + ".ts"
      );
      virtualMap.set(virtualId, resolved);
      return virtualId;
    },
    load(id) {
      const filePath = virtualMap.get(id);
      if (!filePath) return null;
      const bytes = fs.readFileSync(filePath).toString("base64");
      return `const bytes = Buffer.from(${JSON.stringify(bytes)}, "base64");\nexport default new WebAssembly.Module(bytes);\n`;
    },
  };
}

export default defineConfig({
  plugins: [wasmModulePlugin(), react()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "web/src"),
      "@worker": path.resolve(__dirname, "worker/src"),
    },
  },
  test: {
    include: ["worker/src/**/*.test.ts", "web/src/**/*.test.{ts,tsx}"],
    testTimeout: 60_000,
    hookTimeout: 60_000,
  },
});
