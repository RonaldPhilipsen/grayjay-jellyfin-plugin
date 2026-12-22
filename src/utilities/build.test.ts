import assert from "node:assert/strict"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { inspect } from "node:util"
import vm from "node:vm"
import { test } from "vitest"
import { detailsRoutes, homeRoutes, movie, trackerRoutes } from "../testing/helpers.ts"
import type { Source } from "../testing/helpers.ts"
import { installStub } from "../testing/stub.ts"
import { assertPlainScript, bundleScript, renderConfig } from "./build.ts"

const template = readFileSync(new URL("../JellyfinConfig.json", import.meta.url), "utf-8")

test("renderConfig replaces every placeholder", () => {
    const out = renderConfig(template, { JELLYFIN_URL: "https://jf.example/", PLUGIN_URL: "https://git.example/o/r/raw/branch/release" })
    const config = JSON.parse(out)
    assert.equal(config.constants.baseUrl, "https://jf.example")
    assert.deepEqual(config.allowUrls, ["jf.example"])
    assert.equal(config.sourceUrl, "https://git.example/o/r/raw/branch/release/JellyfinConfig.json")
    assert.equal(config.repositoryUrl, "https://git.example/o/r")
    assert.ok(!out.includes("__"))
})

test("renderConfig names the missing variable", () => {
    assert.throws(() => renderConfig(template, { PLUGIN_URL: "https://git.example" }), /JELLYFIN_URL is not set/)
    assert.throws(() => renderConfig(template, { JELLYFIN_URL: "https://jf.example" }), /PLUGIN_URL is not set/)
})

test("renderConfig uses the host name without the port in allowUrls", () => {
    const config = JSON.parse(renderConfig(template, { JELLYFIN_URL: "https://jf.example:8920", PLUGIN_URL: "https://git.example/o/r/raw/branch/release" }))
    assert.equal(config.constants.baseUrl, "https://jf.example:8920")
    assert.deepEqual(config.allowUrls, ["jf.example"])
})

test("a malformed address gives a message without the value", () => {
    const secret = "not-a-url-secret"
    for (const env of [
        { JELLYFIN_URL: secret, PLUGIN_URL: "https://git.example" },
        { JELLYFIN_URL: "https://jf.example", PLUGIN_URL: secret },
    ]) {
        assert.throws(
            () => renderConfig(template, env),
            (e: Error) => /is not a valid address/.test(e.message) && !inspect(e).includes(secret),
        )
    }
})

test("assertPlainScript throws on an import or export line", () => {
    assert.doesNotThrow(() => assertPlainScript('const a = 1\nsource.enable = function () {}\nconst text = "export x"\n'))
    assert.throws(() => assertPlainScript('import { a } from "./a.js"\nx()\n'), /import line/)
    assert.throws(() => assertPlainScript("x()\nexport { x };\n"), /export line/)
})

let bundled: Promise<string> | undefined

/** The text of the bundle. The first call builds it in a new folder in the temp folder of the system. */
function bundleText(): Promise<string> {
    bundled ??= (async () => {
        const dir = mkdtempSync(join(tmpdir(), "jellyfin-bundle-"))
        try {
            return readFileSync(await bundleScript(dir), "utf-8")
        } finally {
            rmSync(dir, { recursive: true, force: true })
        }
    })()
    return bundled
}

// The main protection of the bundle step. Grayjay runs the file as a plain script, so the test does the same with node:vm.
test("the bundle runs as a plain script and the source functions work", async () => {
    const text = await bundleText()
    assert.doesNotMatch(text, /^(import|export) /m)

    const context: Record<string, unknown> = {}
    const stub = installStub({ routes: { ...homeRoutes, ...detailsRoutes("playbackinfo-direct.json"), ...trackerRoutes } }, context)
    vm.createContext(context)
    vm.runInContext(text, context, { filename: "JellyfinScript.js" })
    const plain = context["source"] as Required<JellyfinSource>
    assert.notEqual(plain, (globalThis as { source?: unknown }).source)
    assert.equal(typeof plain.enable, "function")

    plain.enable({} as SourceConfig, { reportPlayback: true, maxQuality: 0 }, JSON.stringify({ userId: "u1" }))
    assert.equal(plain.saveState(), JSON.stringify({ userId: "u1" }))

    const home = plain.getHome() as unknown as { results: { name: string }[]; hasMore: boolean }
    // Array.from makes an array of this realm, so deepEqual compares only the values.
    assert.deepEqual(
        Array.from(home.results, (r) => r.name),
        ["M1", "Show 2 - S01E01 - Episode 1", "L1"],
    )
    assert.equal(home.hasMore, false)
    assert.ok(!stub.requests.some((r) => r.url.includes("/Users/Me")))

    const url = "https://jf.test/web/#/details?id=" + movie.Id + "&gj=v"
    assert.equal(plain.isContentDetailsUrl(url), true)
    const details = plain.getContentDetails(url) as unknown as { name: string; video: { videoSources: (Source & { priority?: boolean })[] } }
    assert.equal(details.name, "Movie 1")
    assert.equal(details.video.videoSources[0]?.name, "Version 1 (direct)")
    assert.equal(details.video.videoSources[0]?.priority, true)

    const tracker = plain.getPlaybackTracker(url)
    assert.ok(tracker !== null)
    tracker.onInit(0)
    const report = stub.requests.at(-1)
    assert.equal(report?.url, "https://jf.test/Sessions/Playing")
    assert.equal((JSON.parse(report?.body ?? "{}") as { ItemId?: string }).ItemId, movie.Id)
})

test("the bundle keeps every source function and has no helper code of the bundler", async () => {
    const text = await bundleText()
    for (const name of [
        "enable",
        "saveState",
        "isContentDetailsUrl",
        "isPlaylistUrl",
        "isChannelUrl",
        "getChannel",
        "getChannelContents",
        "searchChannelContents",
        "getHome",
        "getChannelCapabilities",
        "getChannelPlaylists",
        "getPlaylist",
        "getContentDetails",
        "getContentChapters",
        "getContentRecommendations",
        "getSearchCapabilities",
        "search",
        "searchPlaylists",
        "searchChannels",
        "searchSuggestions",
        "getUserSubscriptions",
        "getUserPlaylists",
        "getPlaybackTracker",
    ]) {
        assert.match(text, new RegExp("\\." + name + " = function"), name)
    }
    for (const helper of ["__defProp", "__export", "__commonJS", "__toESM", "__require", "__esm"]) assert.ok(!text.includes(helper), helper)
})

test("the bundle uses no name that the Grayjay runtime can lack", async () => {
    const text = await bundleText()
    for (const pattern of [
        /\bURL\(/,
        /URLSearchParams/,
        /\.origin\b/,
        /Object\.hasOwn\(/,
        /\.at\(/,
        /replaceAll/,
        /structuredClone/,
        /findLast/,
        /\bprocess\./,
        /\brequire\(/,
    ]) {
        assert.doesNotMatch(text, pattern)
    }
})
