import { createServer } from "node:http"
import { readFileSync } from "node:fs"
import { readFile } from "node:fs/promises"
import { networkInterfaces } from "node:os"
import { execFileSync } from "node:child_process"

// Set PORT to use another port, for example when another program uses 8080.
const PORT = Number(process.env["PORT"] ?? 8080)
const FILES: Record<string, string> = {
    "JellyfinConfig.json": "application/json",
    "JellyfinIcon.png": "image/png",
}

const PAGES: Record<string, string> = {
    "grayjay-jellyfin": "pages/index.html",
    "grayjay-jellyfin/login": "pages/login/index.html",
    "grayjay-jellyfin/login/done": "pages/login/done/index.html",
}

function localAddress(): string {
    for (const list of Object.values(networkInterfaces())) {
        for (const item of list ?? []) {
            if (item.family === "IPv4" && !item.internal) return item.address
        }
    }
    return "localhost"
}

// This server serves both the plugin files and the pages. The build accepts http only in dev mode.
process.env["JELLYFIN_DEV"] = "1"
const address = `http://${localAddress()}:${PORT}`
process.env["PLUGIN_URL"] = address
process.env["PAGES_URL"] = `${address}/grayjay-jellyfin`
execFileSync("node", ["src/utilities/build.ts"], { stdio: "inherit" })
// The script has a name per version. The build writes that name to build/SCRIPT_NAME.
FILES[readFileSync("build/SCRIPT_NAME", "utf-8")] = "application/javascript"

createServer(async (req, res) => {
    // Only the path counts, so JellyfinConfig.json?server=... works.
    const name = new URL(req.url ?? "/", "http://x").pathname.replace(/^\/+|\/+$/g, "")
    const page = Object.hasOwn(PAGES, name) ? PAGES[name] : undefined
    const type = Object.hasOwn(FILES, name) ? FILES[name] : undefined
    if (page === undefined && type === undefined) {
        res.writeHead(404)
        res.end("File not found")
        return
    }
    res.writeHead(200, { "Content-Type": page !== undefined ? "text/html; charset=utf-8" : type })
    res.end(await readFile(`build/${page ?? name}`))
}).listen(PORT, () => {
    console.log(`Server running at ${process.env["PLUGIN_URL"]}/JellyfinConfig.json`)
})
