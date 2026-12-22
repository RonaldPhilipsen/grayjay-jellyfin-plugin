import { createServer } from "node:http"
import { readFile } from "node:fs/promises"
import { networkInterfaces } from "node:os"
import { execFileSync } from "node:child_process"

const PORT = 8080
const TYPES: Record<string, string> = {
    "JellyfinScript.js": "application/javascript",
    "JellyfinConfig.json": "application/json",
    "JellyfinIcon.png": "image/png",
}

function localAddress(): string {
    for (const list of Object.values(networkInterfaces())) {
        for (const item of list ?? []) {
            if (item.family === "IPv4" && !item.internal) return item.address
        }
    }
    return "localhost"
}

// Needs JELLYFIN_URL in the environment or in .env. PLUGIN_URL is this server.
process.env["PLUGIN_URL"] = `http://${localAddress()}:${PORT}`
execFileSync("node", ["src/utilities/build.ts"], { stdio: "inherit" })

createServer(async (req, res) => {
    const name = new URL(req.url ?? "/", "http://x").pathname.replace(/^\//, "")
    const type = Object.hasOwn(TYPES, name) ? TYPES[name] : undefined
    if (type === undefined) {
        res.writeHead(404)
        res.end("File not found")
        return
    }
    res.writeHead(200, { "Content-Type": type })
    res.end(await readFile(`build/${name}`))
}).listen(PORT, () => {
    console.log(`Server running at ${process.env["PLUGIN_URL"]}/JellyfinConfig.json`)
})
