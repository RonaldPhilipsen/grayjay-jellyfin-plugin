// The state of the plugin. Other modules cannot assign an imported `let`, so the state is one object.

import type { BaseItem } from "../types.ts"
import type { Kind } from "./constants.ts"

/** The play session of an item that the user opened. */
export type PlaySession = { mediaSourceId: string; playSessionId: string; playMethod: "DirectPlay" | "DirectStream" | "Transcode" }

export const state: {
    pluginSettings: Record<string, unknown>
    cachedUserId: string | undefined
    /** The address of the server, from `sourceUrl`. */
    cachedBaseUrl: string | undefined
    /** The access token of the user. Only way B reads it. It is part of the saved state. */
    cachedToken: string | undefined
    /** The item that the user opened last. `accessToken` asks the server about it. */
    currentItemId: string | undefined
    /** The play session of each item that the user opened, by item ID. The tracker reads it if this instance has it. */
    readonly playSessions: Map<string, PlaySession>
    /** The kind of each item that the server told us about, by item ID. */
    readonly kindCache: Map<string, Kind | null>
    /** The libraries of the user. Empty until the first request. */
    cachedLibraries: BaseItem[] | undefined
} = {
    pluginSettings: {},
    cachedUserId: undefined,
    cachedBaseUrl: undefined,
    cachedToken: undefined,
    currentItemId: undefined,
    playSessions: new Map(),
    kindCache: new Map(),
    cachedLibraries: undefined,
}

/** Clears all state. The tests call this. */
export function resetState(): void {
    state.pluginSettings = {}
    state.cachedUserId = undefined
    state.cachedBaseUrl = undefined
    state.cachedToken = undefined
    state.currentItemId = undefined
    state.playSessions.clear()
    state.kindCache.clear()
    state.cachedLibraries = undefined
}

/** Later tasks read `maxQuality` and `reportPlayback` from here. */
export function settings(): Record<string, unknown> {
    return state.pluginSettings
}
