import assert from "node:assert/strict"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import vm from "node:vm"
import { test } from "vitest"
import { detailsRoutes, homeRoutes, movie, trackerRoutes } from "../testing/helpers.ts"
import type { Source } from "../testing/helpers.ts"
import { installStub } from "../testing/stub.ts"
import { assertPlainScript, bundleScript, pluginVersion, renderConfig, scriptName } from "./build.ts"

const template = readFileSync(new URL("../JellyfinConfig.json", import.meta.url), "utf-8")

const env = {}

test("the configuration points to the pages on the website", () => {
    const out = renderConfig(template, env, { version: 2000 })
    const config = JSON.parse(out)
    assert.equal(config.sourceUrl, undefined)
    assert.equal(config.constants, undefined)
    assert.deepEqual(config.allowUrls, ["everywhere"])
    assert.equal(config.platformUrl, "https://jellyfin.org")
    // The website serves each page with a trailing slash.
    assert.equal(config.authentication.loginUrl, "https://rphilipsen.nl/grayjay-jellyfin/login/?server=__SERVER_URL__")
    assert.equal(config.authentication.completionUrl, "https://rphilipsen.nl/grayjay-jellyfin/login/done/*")
    assert.deepEqual(config.authenticationDesktop, config.authentication)
    assert.equal(config.repositoryUrl, "https://rphilipsen.nl/grayjay-jellyfin/")
    assert.equal(config.authorUrl, "https://rphilipsen.nl/grayjay-jellyfin/")
    // Only the placeholder that the proxy fills in stays.
    assert.ok(!out.replaceAll("__SERVER_URL__", "").includes("__"))
})

test("pluginVersion turns a release version into the whole number that Grayjay needs", () => {
    assert.equal(pluginVersion("0.1.0", 2), 1000)
    assert.equal(pluginVersion("0.2.0", 2), 2000)
    assert.equal(pluginVersion("1.2.3", 2), 1002003)
    assert.equal(pluginVersion(undefined, 2), 2)
    assert.equal(pluginVersion("", 2), 2)
    for (const bad of ["1.2", "1.2.3.4", "1.2.3-rc.0", "v1.2.3", "0.1000.0", "1.2.1000"]) {
        assert.throws(() => pluginVersion(bad, 2), /RELEASE_VERSION/)
    }
})

test("renderConfig sets the version when it gets one", () => {
    assert.equal(JSON.parse(renderConfig(template, env, { version: 2000 })).version, 2000)
    assert.equal(JSON.parse(renderConfig(template, env)).version, JSON.parse(template).version)
})

test("scriptName gives a name per version", () => {
    assert.equal(scriptName(5002), "JellyfinScript-5002.js")
})

test("renderConfig names the versioned script", () => {
    assert.equal(JSON.parse(renderConfig(template, env, { version: 5002 })).scriptUrl, "./JellyfinScript-5002.js")
})

test("renderConfig sets allowUrls from ALLOW_URLS", () => {
    const allow = (value: string): unknown => JSON.parse(renderConfig(template, { ...env, ALLOW_URLS: value })).allowUrls
    assert.deepEqual(allow("__SERVER_HOST__"), ["__SERVER_HOST__"])
    assert.deepEqual(allow(" jf.example.org , .example.net "), ["jf.example.org", ".example.net"])
    assert.deepEqual(allow("everywhere"), ["everywhere"])
    assert.deepEqual(JSON.parse(renderConfig(template, { ...env, ALLOW_URLS: "" })).allowUrls, ["everywhere"])
    // The version stays when ALLOW_URLS changes the file.
    assert.equal(JSON.parse(renderConfig(template, { ...env, ALLOW_URLS: "jf.example.org" }, { version: 3000 })).version, 3000)
})

test("renderConfig refuses an ALLOW_URLS entry that is not a host name", () => {
    for (const bad of ["https://jf.example.org", "jf.example.org/path", "jf.example.org:8096", "a b", '""', ",", "__OTHER__"]) {
        assert.throws(() => renderConfig(template, { ...env, ALLOW_URLS: bad }), /ALLOW_URLS/, bad)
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
            return readFileSync(await bundleScript(dir, "JellyfinScript.js"), "utf-8")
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
        "getUserHistory",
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
