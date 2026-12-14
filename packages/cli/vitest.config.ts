import { defineConfig } from "vitest/config"

export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    // Сеть вне 127.0.0.1 тестам запрещена (test-network-guard.ts).
    setupFiles: ["src/test-network-guard.ts"],
  },
})
