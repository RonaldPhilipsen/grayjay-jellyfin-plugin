import assert from "node:assert/strict"
import { test } from "vitest"
import { installLinks } from "./install.ts"

test("installLinks encodes the server", () => {
    assert.deepEqual(installLinks("https://plugin.test", "https://example.org/jellyfin"), {
        configUrl: "https://plugin.test/JellyfinConfig.json?server=https%3A%2F%2Fexample.org%2Fjellyfin",
        grayjayUrl: "grayjay://plugin/https://plugin.test/JellyfinConfig.json?server=https%3A%2F%2Fexample.org%2Fjellyfin",
    })
})
