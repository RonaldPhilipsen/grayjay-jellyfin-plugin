import { copyFileSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { build as rolldown } from "rolldown"

type BuildEnv = { JELLYFIN_URL?: string | undefined; PLUGIN_URL?: string | undefined }

function trimSlash(value: string): string {
    return value.replace(/\/+$/, "")
}

/** The host name of an address. The error message leaves out the value, so a build log cannot show it. */
function hostnameOf(value: string, name: string): string {
    let hostname: string
    try {
        hostname = new URL(value).hostname
    } catch {
        hostname = ""
    }
    if (hostname === "") throw new Error(name + " is not a valid address")
    return hostname
}

export function renderConfig(template: string, env: BuildEnv): string {
    if (!env.JELLYFIN_URL) throw new Error("JELLYFIN_URL is not set")
    if (!env.PLUGIN_URL) throw new Error("PLUGIN_URL is not set")
    const jellyfinUrl = trimSlash(env.JELLYFIN_URL)
    const pluginUrl = trimSlash(env.PLUGIN_URL)
    const jellyfinHost = hostnameOf(jellyfinUrl, "JELLYFIN_URL")
    hostnameOf(pluginUrl, "PLUGIN_URL")
    const values: Record<string, string> = {
        __JELLYFIN_URL__: jellyfinUrl,
        // Grayjay compares allowUrls with the host name without the port.
        __JELLYFIN_HOST__: jellyfinHost,
        __PLUGIN_URL__: pluginUrl,
        __PLUGIN_REPO_URL__: pluginUrl.replace(/\/raw\/branch\/release$/, ""),
    }
    return template.replace(/__[A-Z_]+__/g, (name) => values[name] ?? name)
}

/** Throws if the text has an import or export line. Grayjay loads the script as a plain script, not as a module. */
export function assertPlainScript(text: string): void {
    if (/^import /m.test(text)) throw new Error("JellyfinScript.js has an import line")
    if (/^export /m.test(text)) throw new Error("JellyfinScript.js has an export line")
}

/**
 * Bundles the script and its modules into one file in `outDir` and returns its path.
 * The bundle is not minified and keeps the syntax of the source, because Grayjay runs a current V8.
 */
export async function bundleScript(outDir: string): Promise<string> {
    const file = join(outDir, "JellyfinScript.js")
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
    await bundleScript("build")

    const template = readFileSync("src/JellyfinConfig.json", "utf-8")
    writeFileSync("build/JellyfinConfig.json", renderConfig(template, process.env))
    copyFileSync("assets/JellyfinIcon.png", "build/JellyfinIcon.png")
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await build()
