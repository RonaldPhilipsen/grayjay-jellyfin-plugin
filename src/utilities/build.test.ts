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
import { assertPlainScript, buildPages, bundleScript, inlineScript, inlineStyle, pluginVersion, renderConfig, scriptName, siteName } from "./build.ts"

const template = readFileSync(new URL("../JellyfinConfig.json", import.meta.url), "utf-8")

const env = { PLUGIN_URL: "https://plugin.test/o/r/raw/branch/release/", PAGES_URL: "https://pages.test/jellyfin/" }

test("renderConfig fills the plugin and pages addresses", () => {
    const out = renderConfig(template, env)
    const config = JSON.parse(out)
    assert.equal(config.sourceUrl, undefined)
    assert.equal(config.constants, undefined)
    assert.deepEqual(config.allowUrls, ["everywhere"])
    assert.equal(config.platformUrl, "https://jellyfin.org")
    assert.equal(config.authentication.loginUrl, "https://pages.test/jellyfin/login?server=__SERVER_URL__")
    assert.equal(config.authentication.completionUrl, "https://pages.test/jellyfin/login/done?*")
    assert.deepEqual(config.authenticationDesktop, config.authentication)
    assert.equal(config.repositoryUrl, "https://pages.test/jellyfin")
    assert.equal(config.authorUrl, "https://pages.test/jellyfin")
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

test("renderConfig names the missing variable", () => {
    assert.throws(() => renderConfig(template, { PAGES_URL: env.PAGES_URL }), /PLUGIN_URL is not set/)
    assert.throws(() => renderConfig(template, { PLUGIN_URL: env.PLUGIN_URL }), /PAGES_URL is not set/)
})

test("renderConfig needs https unless allowHttp is set", () => {
    const http = { PLUGIN_URL: env.PLUGIN_URL, PAGES_URL: "http://pages.test/jellyfin" }
    assert.throws(() => renderConfig(template, http), /PAGES_URL must start with https:\/\//)
    assert.doesNotThrow(() => renderConfig(template, { PLUGIN_URL: "http://plugin.test", PAGES_URL: http.PAGES_URL }, { allowHttp: true }))
})

test("a malformed address gives a message without the value", () => {
    const secret = "not-a-url-secret"
    for (const bad of [
        { ...env, PLUGIN_URL: secret },
        { ...env, PAGES_URL: secret },
    ]) {
        assert.throws(
            () => renderConfig(template, bad),
            (e: Error) => /is not a valid address/.test(e.message) && !inspect(e).includes(secret),
        )
    }
})

test("buildPages fills the placeholders and inlines the scripts", async () => {
    const dir = mkdtempSync(join(tmpdir(), "jellyfin-pages-"))
    try {
        await buildPages(dir, env, 2)
        const files = ["index.html", "login/index.html", "login/done/index.html"].map((name) => readFileSync(join(dir, name), "utf-8"))
        for (const text of files) {
            assert.doesNotMatch(text, /__(PLUGIN_URL|PAGES_URL|VERSION|SITE_URL|SITE_NAME|SITE_END)__/)
            assert.ok(!text.includes("<!--SCRIPT-->"))
            assert.ok(!text.includes("/*STYLE*/"))
            assert.match(text, /--accent: #00cdff/)
            assert.doesNotMatch(text, /<script src=/)
        }
        assert.ok(files[0]?.includes("https://plugin.test/o/r/raw/branch/release"))
        assert.ok(!files[0]?.includes("release//"))
        assert.ok(files[1]?.includes("https://pages.test/jellyfin/login/done"))
        for (const text of files) assert.ok(text.includes(">pages<span>.test</span></"))
        assert.ok(files[0]?.includes('<a class="brand" href="https://pages.test/">'))
        assert.ok(!files[1]?.includes('<a class="brand"'))
    } finally {
        rmSync(dir, { recursive: true, force: true })
    }
})

test("each page has the Content Security Policy", async () => {
    const policy =
        "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; connect-src https:; form-action 'none'; base-uri 'none'"
    const dir = mkdtempSync(join(tmpdir(), "jellyfin-pages-"))
    try {
        await buildPages(dir, env, 2)
        for (const name of ["index.html", "login/index.html", "login/done/index.html"]) {
            // The formatter may put the attributes on separate lines.
            const html = readFileSync(join(dir, name), "utf-8")
            assert.equal(/<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]*)"/.exec(html)?.[1], policy, name)
        }
    } finally {
        rmSync(dir, { recursive: true, force: true })
    }
})

test("buildPages keeps a quote in an address inside the page script", async () => {
    const dir = mkdtempSync(join(tmpdir(), "jellyfin-pages-"))
    try {
        await buildPages(dir, { PLUGIN_URL: 'https://plugin.test/a"b\u2028c', PAGES_URL: 'https://pages.test/x"y' }, 2)
        for (const name of ["index.html", "login/index.html"]) {
            const html = readFileSync(join(dir, name), "utf-8")
            const script = /<script>([\s\S]*)<\/script>/.exec(html)?.[1] ?? ""
            assert.ok(script.length > 0, name)
            assert.doesNotThrow(() => new vm.Script(script), name)
        }
        const login = readFileSync(join(dir, "login/index.html"), "utf-8")
        assert.ok(login.includes('"https://pages.test/x\\"y/login/done"'))
    } finally {
        rmSync(dir, { recursive: true, force: true })
    }
})

test("inlineScript puts the script in the page and refuses a closing script tag", () => {
    assert.equal(inlineScript("<script><!--SCRIPT--></script>", "a = '$&'"), "<script>a = '$&'</script>")
    assert.throws(() => inlineScript("<script><!--SCRIPT--></script>", 'x = "</script>"'), /closing script tag/)
    assert.throws(() => inlineScript("<script><!--SCRIPT--></script>", 'x = "</SCRIPT >"'), /closing script tag/)
})

test("siteName splits the host of the pages address into a name and its last part", () => {
    assert.deepEqual(siteName("https://www.example.org/jellyfin"), { name: "www.example", end: ".org" })
    assert.deepEqual(siteName("http://localhost:8092/jellyfin"), { name: "localhost", end: "" })
})

test("inlineStyle puts the stylesheet in the page and refuses a closing style tag", () => {
    assert.equal(inlineStyle("<style>/*STYLE*/</style>", "a::after { content: '$&' }"), "<style>a::after { content: '$&' }</style>")
    assert.throws(() => inlineStyle("<style>/*STYLE*/</style>", "p { } </style >"), /closing style tag/)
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
