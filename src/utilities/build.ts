import { copyFileSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { build as rolldown } from "rolldown"

export type BuildEnv = { ALLOW_URLS?: string | undefined }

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

/** Sets the version, the script name and ALLOW_URLS in the configuration. Without either, it returns the template as it is. */
export function renderConfig(template: string, env: BuildEnv, options: { version?: number } = {}): string {
    const allowUrls = readAllowUrls(env.ALLOW_URLS)
    if (options.version === undefined && allowUrls === undefined) return template
    const config = JSON.parse(template) as Record<string, unknown>
    if (allowUrls !== undefined) config["allowUrls"] = allowUrls
    if (options.version !== undefined) {
        config["version"] = options.version
        config["scriptUrl"] = `./${scriptName(options.version)}`
    }
    return JSON.stringify(config, null, 2) + "\n"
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
    // The release workflow sets RELEASE_VERSION. Other builds keep the version of the template.
    const version = pluginVersion(process.env["RELEASE_VERSION"], (JSON.parse(template) as { version: number }).version)
    await bundleScript("build", scriptName(version))
    // The release workflow reads the script name from this file.
    writeFileSync("build/SCRIPT_NAME", scriptName(version))
    writeFileSync("build/JellyfinConfig.json", renderConfig(template, process.env, { version }))
    copyFileSync("assets/JellyfinIcon.png", "build/JellyfinIcon.png")
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await build()
