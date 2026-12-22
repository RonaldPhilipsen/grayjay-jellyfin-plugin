// The libraries of the user and the queries for lists of items.

import type { BaseItem, ItemsResult } from "../types.ts"
import { api, userId } from "./api.ts"
import type { QueryValue } from "./constants.ts"
import { CONTENT_TYPES, FIELDS, LIBRARY_BY_TYPE, PAGE_SIZE } from "./constants.ts"
import { state } from "./state.ts"

/** The query values that every list request shares. The first call can ask the server for the user ID. */
export function listQuery(): Record<string, string | number | boolean> {
    return { userId: userId(), fields: FIELDS, imageTypeLimit: 1, enableImageTypes: "Primary,Backdrop,Thumb" }
}

/** The libraries of the user that the plugin shows. The first call asks the server. */
export function libraries(): BaseItem[] {
    if (state.cachedLibraries === undefined) {
        const result = api<ItemsResult>("GET", "/UserViews", { userId: userId() })
        state.cachedLibraries = result.Items.filter(
            (item) => item.CollectionType !== undefined && Object.prototype.hasOwnProperty.call(CONTENT_TYPES, item.CollectionType),
        )
    }
    return state.cachedLibraries
}

/** The artists of an /Artists request. A failure that is not a sign-in problem gives none, so the libraries still show. */
export function artistsOrEmpty(query: Record<string, QueryValue>): BaseItem[] {
    try {
        return api<ItemsResult>("GET", "/Artists", query).Items
    } catch (error) {
        if (!(error instanceof ScriptException) || error instanceof LoginRequiredException) throw error
        log("Jellyfin artist lookup failed: /Artists")
        return []
    }
}

/** The library of an item: by `ParentId`, then by the type of the item. */
export function libraryOf(item: BaseItem): BaseItem | undefined {
    const all = libraries()
    const parent = all.find((library) => library.Id === item.ParentId)
    if (parent !== undefined) return parent
    const type = item.Type
    if (type === undefined || !Object.prototype.hasOwnProperty.call(LIBRARY_BY_TYPE, type)) return undefined
    return all.find((library) => library.CollectionType === LIBRARY_BY_TYPE[type])
}

/** The query for a list of items in a library. */
export function libraryQuery(library: BaseItem, types: string | undefined, searchTerm: string | undefined, startIndex: number): Record<string, QueryValue> {
    return {
        ...listQuery(),
        parentId: library.Id,
        recursive: true,
        includeItemTypes: types,
        sortBy: "DateCreated,SortName",
        sortOrder: "Descending",
        searchTerm,
        startIndex,
        limit: PAGE_SIZE,
    }
}

export function isBlank(query: string | null | undefined): query is null | undefined | "" {
    return query === null || query === undefined || query.trim() === ""
}

/** The query for a search over all libraries. */
export function searchQuery(searchTerm: string, types: string, startIndex: number): Record<string, QueryValue> {
    return { ...listQuery(), searchTerm, recursive: true, includeItemTypes: types, startIndex, limit: PAGE_SIZE }
}
