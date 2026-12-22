export type NormalizedServer = { ok: true; url: string } | { ok: false; message: string }

export type ServerCheck = "jellyfin" | "not-jellyfin" | "unreachable"

/** Cleans the address that the user typed. The result has no query, no fragment, no `/web` part, and no trailing slash. */
export function normalizeServer(input: string): NormalizedServer {
    const typed = input.trim()
    // An address without a scheme is https. An explicit http:// stays an error.
    const trimmed = typed === "" || typed.includes("://") ? typed : `https://${typed}`
    const match = /^https:\/\/([^/?#]+)([^?#]*)/i.exec(trimmed)
    if (!match) return { ok: false, message: "The plugin supports only servers with https." }
    let path = match[2] ?? ""
    const web = /\/web(?=\/|$)/.exec(path)
    if (web) path = path.slice(0, web.index)
    path = path.replace(/\/+$/, "")
    return { ok: true, url: `https://${match[1]}${path}` }
}

/** Asks the server for its public information. This request carries no Authorization header. */
export async function checkServer(url: string, fetchFn: typeof fetch): Promise<ServerCheck> {
    let response: Response
    try {
        response = await fetchFn(`${url}/System/Info/Public`)
    } catch {
        return "unreachable"
    }
    try {
        const body: unknown = await response.json()
        const name = typeof body === "object" && body !== null ? (body as { ProductName?: unknown }).ProductName : undefined
        return name === "Jellyfin Server" ? "jellyfin" : "not-jellyfin"
    } catch {
        return "not-jellyfin"
    }
}
