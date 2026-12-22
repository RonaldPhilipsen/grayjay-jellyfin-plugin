// The home feed: resume, next up, and the latest items of each library.

import type { BaseItem, ItemsResult } from "../types.ts"
import { api } from "./api.ts"
import { libraries, libraryOf, listQuery } from "./library.ts"
import { kindOf } from "./links.ts"
import { toVideo } from "./mapping.ts"

/** The home feed. A failed section stays empty, but a sign-in problem reaches Grayjay. */
export function homeFeed(): ContentPager {
    const sections: BaseItem[][] = []
    const section = (path: string, read: () => BaseItem[]): void => {
        try {
            sections.push(read())
        } catch (error) {
            // A sign-in problem must reach Grayjay. Any other failure leaves the section empty.
            if (!(error instanceof ScriptException) || error instanceof LoginRequiredException) throw error
            log("Jellyfin home section failed: " + path)
            sections.push([])
        }
    }
    const resume =
        (mediaTypes: string): (() => BaseItem[]) =>
        (): BaseItem[] =>
            api<ItemsResult>("GET", "/UserItems/Resume", { ...listQuery(), mediaTypes, limit: 24 }).Items
    section("/UserItems/Resume", resume("Video"))
    section("/UserItems/Resume", resume("Audio"))
    section("/Shows/NextUp", () => api<ItemsResult>("GET", "/Shows/NextUp", { ...listQuery(), limit: 24 }).Items)
    let found: BaseItem[] | undefined
    section("/UserViews", () => {
        found = libraries()
        return []
    })
    for (const library of found ?? []) {
        if (library.CollectionType === "music") {
            section("/Items", () =>
                firstTrackPerAlbum(
                    api<ItemsResult>("GET", "/Items", {
                        ...listQuery(),
                        parentId: library.Id,
                        includeItemTypes: "Audio",
                        recursive: true,
                        sortBy: "DateCreated,ParentIndexNumber,IndexNumber",
                        sortOrder: "Descending,Ascending,Ascending",
                        limit: 200,
                    }).Items,
                    16,
                ),
            )
        } else {
            section("/Items/Latest", () => api<BaseItem[]>("GET", "/Items/Latest", { ...listQuery(), parentId: library.Id, limit: 16, groupItems: false }))
        }
    }
    return new ContentPager(
        mergeHome(sections).map((item) => toVideo(item, found === undefined ? undefined : libraryOf(item))),
        false,
    )
}

/** Joins the home sections in order. An item shows one time, and only videos stay. */
export function mergeHome(sections: BaseItem[][]): BaseItem[] {
    const seen = new Set<string>()
    const merged: BaseItem[] = []
    for (const items of sections) {
        for (const item of items) {
            if (kindOf(item) !== "v" || seen.has(item.Id)) continue
            seen.add(item.Id)
            merged.push(item)
        }
    }
    return merged
}

/** The first track of each album, in the given order, up to `limit` tracks. */
export function firstTrackPerAlbum(tracks: BaseItem[], limit: number): BaseItem[] {
    const seen = new Set<string>()
    const result: BaseItem[] = []
    for (const track of tracks) {
        if (result.length >= limit) break
        const album = track.AlbumId ?? track.Id
        if (seen.has(album)) continue
        seen.add(album)
        result.push(track)
    }
    return result
}
