import { defineConfig } from "vitest/config"

export default defineConfig({
    test: {
        include: ["src/**/*.test.ts"],
        // The stub globals must exist before a test file imports the plugin modules.
        setupFiles: ["src/testing/setup.ts"],
    },
})
