// The item links of the plugin: their address, and the kind of item that they point to.

import type { BaseItem } from "../types.ts"
import { api, baseUrl, userId } from "./api.ts"
import type { Kind } from "./constants.ts"
import { KIND_BY_TYPE } from "./constants.ts"
import { state } from "./state.ts"

export function itemUrl(id: string, kind: Kind): string {
    return baseUrl() + "/web/#/details?id=" + encodeURIComponent(id) + "&gj=" + kind
}

/**
 * Reads a Jellyfin web link. Returns null if the link is not a details link of this server.
 * It uses plain string work, because the Grayjay runtime may lack the web URL classes.
 */
export function parseItemUrl(url: string): { id: string; kind: Kind | null } | null {
    const prefix = baseUrl() + "/web/"
    if (!url.startsWith(prefix)) return null
    const rest = url.slice(prefix.length)
    const start = rest.startsWith("#/details?") ? 10 : rest.startsWith("#!/details?") ? 11 : -1
    if (start < 0) return null
    let id: string | undefined
    let marker: string | undefined
    try {
        for (const pair of rest.slice(start).split("&")) {
            const eq = pair.indexOf("=")
            if (eq < 0) continue
            const key = decodeURIComponent(pair.slice(0, eq))
            const value = decodeURIComponent(pair.slice(eq + 1))
            if (key === "id" && id === undefined) id = value
            else if (key === "gj" && marker === undefined) marker = value
        }
    } catch {
        return null
    }
    if (!id) return null
    return { id, kind: marker === "v" || marker === "p" || marker === "c" ? marker : null }
}

export function kindOf(item: BaseItem): Kind | null {
    const type = item.Type
    return type !== undefined && Object.prototype.hasOwnProperty.call(KIND_BY_TYPE, type) ? (KIND_BY_TYPE[type] ?? null) : null
}

/** Asks the server for the kind of an item. Returns undefined if the request fails. */
function serverKind(id: string): Kind | null | undefined {
    if (state.kindCache.has(id)) return state.kindCache.get(id)
    try {
        let uid: string | undefined
        try {
            uid = userId()
        } catch {
            uid = undefined
        }
        const kind = kindOf(api<BaseItem>("GET", "/Items/" + encodeURIComponent(id), { userId: uid }))
        state.kindCache.set(id, kind)
        return kind
    } catch {
        return undefined
    }
}

/** True if the link points to an item of this kind. `fallback` is the answer if the server cannot tell. */
export function linkIs(url: string, kind: Kind, fallback: boolean): boolean {
    const link = parseItemUrl(url)
    if (link === null) return false
    if (link.kind !== null) return link.kind === kind
    const found = serverKind(link.id)
    return found === undefined ? fallback : found === kind
}

/** The item ID of a Jellyfin link. */
export function linkId(url: string): string {
    const link = parseItemUrl(url)
    if (link === null) throw new ScriptException("This is not a Jellyfin link")
    return link.id
}
