// Requests to the Jellyfin server.

import type { UserDto } from "../types.ts"
import type { QueryValue } from "./constants.ts"
import { state } from "./state.ts"

export function baseUrl(): string {
    const config = plugin.config as unknown as { constants?: { baseUrl?: string } }
    return (config.constants?.baseUrl ?? "").replace(/\/+$/, "")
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
