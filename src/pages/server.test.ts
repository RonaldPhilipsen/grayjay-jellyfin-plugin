import assert from "node:assert/strict"
import { test } from "vitest"
import { checkServer, normalizeServer } from "./server.ts"

test("normalizeServer cleans an address", () => {
    assert.deepEqual(normalizeServer("  https://jf.example/  "), { ok: true, url: "https://jf.example" })
    assert.deepEqual(normalizeServer("HTTPS://jf.example"), { ok: true, url: "https://jf.example" })
    assert.deepEqual(normalizeServer("https://jf.example/web/#/home"), { ok: true, url: "https://jf.example" })
    assert.deepEqual(normalizeServer("https://example.org/jellyfin/web/index.html"), { ok: true, url: "https://example.org/jellyfin" })
    assert.deepEqual(normalizeServer("https://example.org/jellyfin"), { ok: true, url: "https://example.org/jellyfin" })
})

test("normalizeServer keeps a path that only starts with web", () => {
    assert.deepEqual(normalizeServer("https://example.org/website"), { ok: true, url: "https://example.org/website" })
})

test("normalizeServer rejects http and empty input", () => {
    for (const bad of ["", "http://jf.example", "https://", "ftp://jf.example", "   "]) assert.equal(normalizeServer(bad).ok, false)
    assert.match((normalizeServer("http://jf.example") as { message: string }).message, /https/)
})

test("checkServer tells Jellyfin from other replies", async () => {
    const reply = (body: unknown) => (async () => new Response(JSON.stringify(body))) as typeof fetch
    assert.equal(await checkServer("https://jf.example", reply({ ProductName: "Jellyfin Server" })), "jellyfin")
    assert.equal(await checkServer("https://jf.example", reply({ ProductName: "Other" })), "not-jellyfin")
    assert.equal(await checkServer("https://jf.example", (async () => new Response("<html>")) as typeof fetch), "not-jellyfin")
    assert.equal(
        await checkServer("https://jf.example", (async () => {
            throw new TypeError("Failed to fetch")
        }) as typeof fetch),
        "unreachable",
    )
})

test("checkServer requests the public info with no Authorization header", async () => {
    let seen: { url: string; headers: unknown } | undefined
    const fetchFn = (async (url: string, init?: RequestInit) => {
        seen = { url, headers: init?.headers }
        return new Response(JSON.stringify({ ProductName: "Jellyfin Server" }))
    }) as typeof fetch
    await checkServer("https://jf.example/jellyfin", fetchFn)
    assert.equal(seen?.url, "https://jf.example/jellyfin/System/Info/Public")
    assert.equal(seen?.headers, undefined)
})

test("normalizeServer treats an address without a scheme as https", () => {
    assert.deepEqual(normalizeServer("jf.example.org"), { ok: true, url: "https://jf.example.org" })
    assert.deepEqual(normalizeServer(" jf.example:8920/web/ "), { ok: true, url: "https://jf.example:8920" })
    assert.deepEqual(normalizeServer("example.org/jellyfin"), { ok: true, url: "https://example.org/jellyfin" })
})
