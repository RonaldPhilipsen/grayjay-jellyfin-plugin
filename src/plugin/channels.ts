// Channels: a library, or an artist in a music library.

import type { BaseItem, ItemsResult } from "../types.ts"
import { api, userId } from "./api.ts"
import type { QueryValue } from "./constants.ts"
import { CONTENT_TYPES, PAGE_SIZE, PLAYLIST_TYPES } from "./constants.ts"
import { libraries, libraryOf, libraryQuery, listQuery } from "./library.ts"
import { linkId } from "./links.ts"
import { toChannel, toPlaylist, toVideo } from "./mapping.ts"
import { ItemPlaylistPager, ItemVideoPager } from "./pagers.ts"

/** The target of a channel link. A library ID wins. Any other ID is an artist, and then `library` is undefined. */
function channelTarget(url: string): { id: string; library: BaseItem | undefined } {
    const id = linkId(url)
    return { id, library: libraries().find((item) => item.Id === id) }
}

/** The query for the tracks of an artist, newest album first and in album order. */
function artistTracksQuery(artistId: string, searchTerm: string | undefined, startIndex: number): Record<string, QueryValue> {
    return {
        ...listQuery(),
        artistIds: artistId,
        recursive: true,
        includeItemTypes: "Audio",
        sortBy: "PremiereDate,Album,ParentIndexNumber,IndexNumber",
        sortOrder: "Descending,Ascending,Ascending,Ascending",
        searchTerm,
        startIndex,
        limit: PAGE_SIZE,
    }
}

/** The query for the albums of an artist, newest first. */
function artistAlbumsQuery(artistId: string, startIndex: number): Record<string, QueryValue> {
    return {
        ...listQuery(),
        albumArtistIds: artistId,
        recursive: true,
        includeItemTypes: "MusicAlbum",
        sortBy: "PremiereDate,SortName",
        sortOrder: "Descending",
        startIndex,
        limit: PAGE_SIZE,
    }
}

/** The channel of a link. A library needs no request. */
export function channelOf(url: string): PlatformChannel {
    const target = channelTarget(url)
    return toChannel(target.library ?? api<BaseItem>("GET", "/Items/" + encodeURIComponent(target.id), { userId: userId() }))
}

/** The videos of a channel. `searchTerm` undefined lists all of them. */
export function channelContents(url: string, searchTerm: string | undefined): ItemVideoPager {
    const target = channelTarget(url)
    const library = target.library
    if (library === undefined) {
        return new ItemVideoPager(
            (startIndex) => api<ItemsResult>("GET", "/Items", artistTracksQuery(target.id, searchTerm, startIndex)),
            (item) => toVideo(item, libraryOf(item)),
        )
    }
    const types = CONTENT_TYPES[library.CollectionType ?? ""]
    return new ItemVideoPager(
        (startIndex) => api<ItemsResult>("GET", "/Items", libraryQuery(library, types, searchTerm, startIndex)),
        (item) => toVideo(item, library),
    )
}

/** The playlists of a channel: the albums of an artist, or the shows, albums, or collections of a library. */
export function channelPlaylists(url: string): ItemPlaylistPager {
    const target = channelTarget(url)
    const library = target.library
    if (library === undefined) {
        return new ItemPlaylistPager(
            (startIndex) => api<ItemsResult>("GET", "/Items", artistAlbumsQuery(target.id, startIndex)),
            (item) => toPlaylist(item, libraryOf(item)),
        )
    }
    const types = PLAYLIST_TYPES[library.CollectionType ?? ""]
    return new ItemPlaylistPager(
        (startIndex) => api<ItemsResult>("GET", "/Items", libraryQuery(library, types, undefined, startIndex)),
        (item) => toPlaylist(item, library),
    )
}
