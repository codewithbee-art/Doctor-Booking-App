import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "path";

export default defineConfig({
  // @vitejs/plugin-react transforms JSX in .tsx files before
  // vite:import-analysis runs, overriding tsconfig "jsx": "preserve".
  plugins: [react()],
  test: {
    environment: "node",
    isolate: true,
  },
  resolve: {
    alias: {
      // Mirror the "@/*" path alias from tsconfig.json.
      "@": path.resolve(__dirname, "."),
    },
  },
});
