export type NormalizedServer = { ok: true; url: string } | { ok: false; message: string }

export type ServerCheck = { kind: "jellyfin" } | { kind: "not-jellyfin"; reason: string } | { kind: "unreachable" }

const HTTPS_ONLY = "The plugin supports only servers with https."

/** Cleans the address that the user typed. The result has no query, no fragment, no `/web` part, and no trailing slash. */
export function normalizeServer(input: string): NormalizedServer {
    const typed = input.trim()
    // "http:/host" and "https:host" are typos of a scheme, not a host name.
    if (/^https?:(?!\/\/)/i.test(typed)) return { ok: false, message: HTTPS_ONLY }
    // An address without a scheme is https. An explicit http:// stays an error.
    const trimmed = typed === "" || typed.includes("://") ? typed : `https://${typed}`
    const match = /^https:\/\/([^/?#]+)([^?#]*)/i.exec(trimmed)
    if (!match) return { ok: false, message: HTTPS_ONLY }
    let path = match[2] ?? ""
    const web = /\/web(?=\/|$)/.exec(path)
    if (web) path = path.slice(0, web.index)
    path = path.replace(/\/+$/, "")
    return { ok: true, url: `https://${match[1]}${path}` }
}

/** The message for an address that answers, but not as Jellyfin. */
export function notJellyfinMessage(reason: string): string {
    return `This address does not belong to a Jellyfin server (${reason}). Check the address and try again.`
}

/** Asks the server for its public information. This request carries no Authorization header. */
export async function checkServer(url: string, fetchFn: typeof fetch): Promise<ServerCheck> {
    let response: Response
    try {
        response = await fetchFn(`${url}/System/Info/Public`)
    } catch {
        return { kind: "unreachable" }
    }
    if (!response.ok) return { kind: "not-jellyfin", reason: `HTTP ${response.status}` }
    let body: unknown
    try {
        body = await response.json()
    } catch {
        return { kind: "not-jellyfin", reason: "the reply is not JSON" }
    }
    const name = typeof body === "object" && body !== null ? (body as { ProductName?: unknown }).ProductName : undefined
    return name === "Jellyfin Server" ? { kind: "jellyfin" } : { kind: "not-jellyfin", reason: 'the reply has no ProductName "Jellyfin Server"' }
}
