// Requests to the Jellyfin server.

import type { UserDto } from "../types.ts"
import type { QueryValue } from "./constants.ts"
import { state } from "./state.ts"

export const NO_SERVER_MESSAGE = "This installation has no valid Jellyfin server. Remove the source, and install it again from the install page."

/** Reads the `server` value from the install address. The message never shows the address. */
export function serverFromSourceUrl(sourceUrl: string | undefined): string {
    if (sourceUrl === undefined) throw new ScriptException(NO_SERVER_MESSAGE)
    // A fragment ends the address, so a "?" after a "#" does not start a query.
    const hash = sourceUrl.indexOf("#")
    const address = hash === -1 ? sourceUrl : sourceUrl.slice(0, hash)
    const queryStart = address.indexOf("?")
    if (queryStart === -1) throw new ScriptException(NO_SERVER_MESSAGE)
    const query = address.slice(queryStart + 1)
    for (const pair of query.split("&")) {
        const equals = pair.indexOf("=")
        const key = equals === -1 ? pair : pair.slice(0, equals)
        let decodedKey: string
        try {
            decodedKey = decodeURIComponent(key)
        } catch {
            continue
        }
        if (decodedKey !== "server") continue
        let value: string
        try {
            value = decodeURIComponent(equals === -1 ? "" : pair.slice(equals + 1))
        } catch {
            throw new ScriptException(NO_SERVER_MESSAGE)
        }
        const server = value.replace(/\/+$/, "")
        // An address needs a host after "https://". "https:///x" has only a path.
        const host = server.slice("https://".length)
        if (!server.toLowerCase().startsWith("https://") || host === "" || host.startsWith("/")) throw new ScriptException(NO_SERVER_MESSAGE)
        return server
    }
    throw new ScriptException(NO_SERVER_MESSAGE)
}

/** The address of the Jellyfin server. The first call reads it from `plugin.config.sourceUrl`. */
export function baseUrl(): string {
    if (state.cachedBaseUrl === undefined) {
        state.cachedBaseUrl = serverFromSourceUrl((plugin.config as unknown as { sourceUrl?: string }).sourceUrl)
    }
    return state.cachedBaseUrl
}

export function api<T>(method: "GET" | "POST", path: string, query?: Record<string, QueryValue>, body?: unknown): T {
    if (!bridge.isLoggedIn()) throw new LoginRequiredException("Sign in to Jellyfin")
    const queryText = Object.entries(query ?? {})
        .filter(([, value]) => value !== undefined)
        .map(([key, value]) => encodeURIComponent(key) + "=" + encodeURIComponent(String(value)))
        .join("&")
    const url = baseUrl() + path + (queryText === "" ? "" : "?" + queryText)
    const headers: Record<string, string> = { Accept: "application/json" }
    let response
    if (method === "GET") {
        response = http.GET(url, headers, true)
    } else {
        if (body !== undefined) headers["Content-Type"] = "application/json"
        response = http.POST(url, body === undefined ? "" : JSON.stringify(body), headers, true)
    }
    const code: number = response.code
    if (code === 401) throw new LoginRequiredException("Sign in to Jellyfin")
    if (!response.isOk) throw new ScriptException("Jellyfin request failed: " + method + " " + path + " (" + code + ")")
    if (!response.body) return undefined as T
    try {
        return JSON.parse(response.body) as T
    } catch {
        throw new ScriptException("Jellyfin request failed: " + method + " " + path + " (not JSON)")
    }
}

/** The ID of the signed-in user. The first call asks the server. */
export function userId(): string {
    if (state.cachedUserId === undefined) state.cachedUserId = api<UserDto>("GET", "/Users/Me").Id
    return state.cachedUserId
}
