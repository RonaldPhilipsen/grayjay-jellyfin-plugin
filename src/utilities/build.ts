import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { build as rolldown } from "rolldown"

export type BuildEnv = { PLUGIN_URL?: string | undefined; PAGES_URL?: string | undefined; ALLOW_URLS?: string | undefined }

/**
 * The placeholder that a proxy replaces with the host of the `server` argument when it serves the configuration.
 * The underscores make it an invalid host name, so a configuration that nobody filled in allows no host.
 */
export const SERVER_HOST_PLACEHOLDER = "__SERVER_HOST__"

/**
 * Reads ALLOW_URLS: a comma-separated list of host names (`.example.org` also allows its subdomains),
 * `everywhere`, or the server host placeholder. Without a value, it returns undefined.
 */
function readAllowUrls(value: string | undefined): string[] | undefined {
    if (value === undefined || value.trim() === "") return undefined
    const entries = value.split(",").map((entry) => entry.trim())
    for (const entry of entries) {
        if (entry === "everywhere" || entry === SERVER_HOST_PLACEHOLDER) continue
        if (!/^\.?[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)*$/.test(entry)) {
            throw new Error(`ALLOW_URLS entry "${entry}" is not a host name, "everywhere" or ${SERVER_HOST_PLACEHOLDER}`)
        }
    }
    return entries
}

function trimSlash(value: string): string {
    return value.replace(/\/+$/, "")
}

/** Throws if the address is not valid. The error message leaves out the value, so a build log cannot show it. */
function checkAddress(value: string, name: string, allowHttp: boolean): void {
    let protocol = ""
    let hostname = ""
    try {
        const url = new URL(value)
        protocol = url.protocol
        hostname = url.hostname
    } catch {
        // The checks below throw.
    }
    if (hostname === "") throw new Error(name + " is not a valid address")
    if (protocol !== "https:" && !(allowHttp && protocol === "http:")) throw new Error(name + " must start with https://")
}

/** Reads and checks the two addresses and removes their trailing slashes. */
function readAddresses(env: BuildEnv, allowHttp: boolean): { pluginUrl: string; pagesUrl: string } {
    if (!env.PLUGIN_URL) throw new Error("PLUGIN_URL is not set")
    if (!env.PAGES_URL) throw new Error("PAGES_URL is not set")
    const pluginUrl = trimSlash(env.PLUGIN_URL)
    const pagesUrl = trimSlash(env.PAGES_URL)
    checkAddress(pluginUrl, "PLUGIN_URL", allowHttp)
    checkAddress(pagesUrl, "PAGES_URL", allowHttp)
    return { pluginUrl, pagesUrl }
}

/**
 * Turns a release version such as "0.2.0" into the whole number that Grayjay needs:
 * major * 1000000 + minor * 1000 + patch. Without a release version, it returns `fallback`.
 */
export function pluginVersion(release: string | undefined, fallback: number): number {
    if (!release) return fallback
    const match = /^(\d+)\.(\d{1,3})\.(\d{1,3})$/.exec(release)
    if (!match) throw new Error(`RELEASE_VERSION "${release}" is not a version such as 1.2.3 with parts below 1000`)
    const [, major, minor, patch] = match.map(Number) as [number, number, number, number]
    return major * 1_000_000 + minor * 1000 + patch
}

/**
 * The file name of the plugin script for a version. Each version has its own name, so that a new
 * configuration never points to an old script that a cache or an upload in progress still serves.
 */
export function scriptName(version: number): string {
    return `JellyfinScript-${version}.js`
}

export function renderConfig(template: string, env: BuildEnv, options: { allowHttp?: boolean; version?: number } = {}): string {
    // The plugin address is checked here too, so that a build without it fails early.
    const { pagesUrl } = readAddresses(env, options.allowHttp ?? false)
    const values: Record<string, string> = { __PAGES_URL__: pagesUrl }
    const allowUrls = readAllowUrls(env.ALLOW_URLS)
    const text = template.replace(/__[A-Z_]+__/g, (name) => values[name] ?? name)
    if (options.version === undefined && allowUrls === undefined) return text
    const config = JSON.parse(text) as Record<string, unknown>
    if (allowUrls !== undefined) config["allowUrls"] = allowUrls
    if (options.version !== undefined) {
        config["version"] = options.version
        config["scriptUrl"] = `./${scriptName(options.version)}`
    }
    return JSON.stringify(config, null, 2) + "\n"
}

/** Puts the script in place of the marker in the page. Throws if the script could end the script element early. */
export function inlineScript(html: string, script: string): string {
    if (/<\/script/i.test(script)) throw new Error("A page script contains a closing script tag")
    // A function as the replacement keeps `$` in the script as it is.
    return html.replace("<!--SCRIPT-->", () => script)
}

/** Splits the host of the pages address for the page header: "www.example.org" gives "www.example" and ".org". */
export function siteName(pagesUrl: string): { name: string; end: string } {
    const host = new URL(pagesUrl).hostname
    const dot = host.lastIndexOf(".")
    return dot > 0 ? { name: host.slice(0, dot), end: host.slice(dot) } : { name: host, end: "" }
}

/** Puts the stylesheet in place of the marker in the page. Throws if the stylesheet could end the style element early. */
export function inlineStyle(html: string, css: string): string {
    if (/<\/style/i.test(css)) throw new Error("The page stylesheet contains a closing style tag")
    return html.replace("/*STYLE*/", () => css)
}

async function bundlePage(entry: string): Promise<string> {
    const dir = mkdtempSync(join(tmpdir(), "jellyfin-page-"))
    try {
        const file = join(dir, "page.js")
        await rolldown({
            input: fileURLToPath(new URL("../pages/" + entry, import.meta.url)),
            platform: "browser",
            tsconfig: fileURLToPath(new URL("../../tsconfig.json", import.meta.url)),
            output: { file, format: "iife", minify: false },
        })
        return readFileSync(file, "utf-8")
    } finally {
        rmSync(dir, { recursive: true, force: true })
    }
}

/** Writes the install page, the login page, and the done page into `outDir`. */
export async function buildPages(
    outDir: string,
    env: Required<Pick<BuildEnv, "PLUGIN_URL" | "PAGES_URL">>,
    version: number,
    options: { allowHttp?: boolean } = {},
): Promise<void> {
    const { pluginUrl, pagesUrl } = readAddresses(env, options.allowHttp ?? false)
    const site = siteName(pagesUrl)
    const values: Record<string, string> = {
        __PLUGIN_URL__: pluginUrl,
        __PAGES_URL__: pagesUrl,
        __VERSION__: String(version),
        __SITE_URL__: new URL(pagesUrl).origin,
        __SITE_NAME__: site.name,
        __SITE_END__: site.end,
    }
    const fill = (text: string, escape: (value: string) => string): string =>
        text.replace(/__(PLUGIN_URL|PAGES_URL|VERSION|SITE_URL|SITE_NAME|SITE_END)__/g, (name) => {
            const value = values[name]
            return value === undefined ? name : escape(value)
        })
    // The page scripts have each placeholder inside a string in double quotes.
    const inScript = (value: string): string => JSON.stringify(value).slice(1, -1).replaceAll("<", "\\u003c")
    const inHtml = (value: string): string => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;")
    const read = (name: string): string => readFileSync(fileURLToPath(new URL("../pages/" + name, import.meta.url)), "utf-8")
    const css = read("style.css")
    // Each part gets its values before the inline step, so that a value is never filled in twice.
    const page = (name: string): string => fill(inlineStyle(read(name), css), inHtml)
    const script = async (entry: string): Promise<string> => fill(await bundlePage(entry), inScript)
    const pages: [string, string][] = [
        ["index.html", inlineScript(page("install.html"), await script("install.entry.ts"))],
        ["login/index.html", inlineScript(page("login.html"), await script("login.entry.ts"))],
        ["login/done/index.html", page("done.html")],
    ]
    for (const [path, html] of pages) {
        const file = join(outDir, path)
        mkdirSync(dirname(file), { recursive: true })
        writeFileSync(file, html)
    }
}

/** Throws if the text has an import or export line. Grayjay loads the script as a plain script, not as a module. */
export function assertPlainScript(text: string): void {
    if (/^import /m.test(text)) throw new Error("The plugin script has an import line")
    if (/^export /m.test(text)) throw new Error("The plugin script has an export line")
}

/**
 * Bundles the script and its modules into one file in `outDir` and returns its path.
 * The bundle is not minified and keeps the syntax of the source, because Grayjay runs a current V8.
 */
export async function bundleScript(outDir: string, name: string): Promise<string> {
    const file = join(outDir, name)
    await rolldown({
        input: fileURLToPath(new URL("../JellyfinScript.ts", import.meta.url)),
        platform: "neutral",
        tsconfig: fileURLToPath(new URL("../../tsconfig.json", import.meta.url)),
        transform: { target: "esnext" },
        output: { file, format: "esm", minify: false },
    })
    assertPlainScript(readFileSync(file, "utf-8"))
    return file
}

// Reads KEY=VALUE lines. Variables that are already set win over the file.
export function loadEnvFile(path: string, target: Record<string, string | undefined>): void {
    if (!existsSync(path)) return
    for (const line of readFileSync(path, "utf-8").split(/\r?\n/)) {
        const match = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line)
        if (!match || line.trimStart().startsWith("#")) continue
        const [, key, raw] = match
        if (key === undefined || raw === undefined || target[key] !== undefined) continue
        target[key] = raw.replace(/^(["'])(.*)\1$/, "$2")
    }
}

async function build(): Promise<void> {
    loadEnvFile(".env", process.env)
    rmSync("build", { recursive: true, force: true })
    const template = readFileSync("src/JellyfinConfig.json", "utf-8")
    const allowHttp = process.env["JELLYFIN_DEV"] === "1"
    // The release workflow sets RELEASE_VERSION. Other builds keep the version of the template.
    const version = pluginVersion(process.env["RELEASE_VERSION"], (JSON.parse(template) as { version: number }).version)
    await bundleScript("build", scriptName(version))
    // The release workflow reads the script name from this file.
    writeFileSync("build/SCRIPT_NAME", scriptName(version))
    writeFileSync("build/JellyfinConfig.json", renderConfig(template, process.env, { allowHttp, version }))
    copyFileSync("assets/JellyfinIcon.png", "build/JellyfinIcon.png")

    const { PLUGIN_URL = "", PAGES_URL = "" } = process.env
    await buildPages("build/pages", { PLUGIN_URL, PAGES_URL }, version, { allowHttp })
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await build()
