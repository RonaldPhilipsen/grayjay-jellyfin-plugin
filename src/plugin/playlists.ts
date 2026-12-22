// Playlists: a show, a season, an album, a collection, or a Jellyfin playlist.

import type { BaseItem, ItemsResult } from "../types.ts"
import { api, userId } from "./api.ts"
import { PAGE_SIZE } from "./constants.ts"
import { libraryOf, listQuery } from "./library.ts"
import { itemUrl, kindOf, linkId } from "./links.ts"
import { playlistFields, toVideo } from "./mapping.ts"
import { ItemVideoPager } from "./pagers.ts"

/** One page of the items in a playlist. The request depends on the type of the playlist. */
function playlistItems(item: BaseItem, startIndex: number): ItemsResult {
    const paging = { ...listQuery(), startIndex, limit: PAGE_SIZE }
    const id = encodeURIComponent(item.Id)
    switch (item.Type) {
        case "Series":
            return api<ItemsResult>("GET", "/Shows/" + id + "/Episodes", paging)
        case "Season":
            if (!item.SeriesId) throw new ScriptException("This Jellyfin season has no show")
            return api<ItemsResult>("GET", "/Shows/" + encodeURIComponent(item.SeriesId) + "/Episodes", { ...paging, seasonId: item.Id })
        case "Playlist":
            return api<ItemsResult>("GET", "/Playlists/" + id + "/Items", paging)
        default:
            return api<ItemsResult>("GET", "/Items", { ...paging, parentId: item.Id, sortBy: "ParentIndexNumber,IndexNumber,SortName" })
    }
}

/** The details of a playlist link, with a pager of its items. */
export function playlistDetails(url: string): PlatformPlaylistDetails {
    const item = api<BaseItem>("GET", "/Items/" + encodeURIComponent(linkId(url)), { userId: userId() })
    if (kindOf(item) !== "p") throw new ScriptException("This Jellyfin item is not a playlist")
    return new PlatformPlaylistDetails({
        ...playlistFields(item, libraryOf(item)),
        contents: new ItemVideoPager(
            (startIndex) => playlistItems(item, startIndex),
            (child) => toVideo(child, libraryOf(child)),
        ),
    })
}

/** The links of all Jellyfin playlists of the user. It reads all pages. */
export function userPlaylists(): string[] {
    const urls: string[] = []
    for (let startIndex = 0; ;) {
        const result = api<ItemsResult>("GET", "/Items", {
            userId: userId(),
            includeItemTypes: "Playlist",
            recursive: true,
            startIndex,
            limit: PAGE_SIZE,
        })
        for (const item of result.Items) urls.push(itemUrl(item.Id, "p"))
        startIndex += result.Items.length
        if (result.Items.length === 0 || startIndex >= result.TotalRecordCount) return urls
    }
}
