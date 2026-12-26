// The entry file of the plugin. Grayjay loads the bundle of this file as a plain script.
// It sets the `source` functions. The modules in `plugin/` do the work.

import type { ItemsResult } from "./types.ts"
import { api, userId } from "./plugin/api.ts"
import { channelContents, channelOf, channelPlaylists } from "./plugin/channels.ts"
import { contentChapters, contentDetails, contentRecommendations } from "./plugin/details.ts"
import { userHistory } from "./plugin/history.ts"
import { homeFeed } from "./plugin/home.ts"
import { artistsOrEmpty, isBlank, libraries, libraryOf, searchQuery } from "./plugin/library.ts"
import { itemUrl, linkIs } from "./plugin/links.ts"
import { toChannel, toPlaylist, toVideo } from "./plugin/mapping.ts"
import { ItemPlaylistPager, ItemVideoPager } from "./plugin/pagers.ts"
import { playlistDetails, userPlaylists } from "./plugin/playlists.ts"
import { state } from "./plugin/state.ts"
import { playbackTrackerFor } from "./plugin/tracker.ts"

source.enable = function (_config: SourceConfig, settings: unknown, savedState?: string | null): void {
    state.pluginSettings = (settings ?? {}) as Record<string, unknown>
    if (typeof savedState !== "string") return
    try {
        const saved: unknown = JSON.parse(savedState)
        const id = (saved as { userId?: unknown } | null)?.userId
        if (typeof id === "string" && id !== "") state.cachedUserId = id
        const token = (saved as { accessToken?: unknown } | null)?.accessToken
        if (typeof token === "string" && token !== "") state.cachedToken = token
    } catch {
        // A saved state that does not parse is ignored.
    }
}

source.saveState = function (): string {
    return JSON.stringify({ userId: state.cachedUserId, accessToken: state.cachedToken })
}

source.isContentDetailsUrl = function (url: string): boolean {
    return linkIs(url, "v", true)
}

source.isPlaylistUrl = function (url: string): boolean {
    return linkIs(url, "p", false)
}

source.isChannelUrl = function (url: string): boolean {
    return linkIs(url, "c", false)
}

source.getChannel = function (url: string): PlatformChannel {
    return channelOf(url)
}

source.getChannelContents = function (url: string): ContentPager {
    return channelContents(url, undefined)
}

source.searchChannelContents = function (url: string, query: string): ContentPager {
    return channelContents(url, query)
}

source.getHome = function (): ContentPager {
    return homeFeed()
}

source.getChannelCapabilities = function (): ResultCapabilities<string, FeedType> {
    return new ResultCapabilities([Type.Feed.Videos], [Type.Order.Chronological], [])
}

source.getChannelPlaylists = function (url: string): PlaylistPager {
    return channelPlaylists(url)
}

source.getPlaylist = function (url: string): PlatformPlaylistDetails {
    return playlistDetails(url)
}

source.getContentDetails = function (url: string): PlatformContentDetails {
    return contentDetails(url)
}

;(source as JellyfinSource).getContentChapters = function (url: string): JellyfinChapter[] {
    return contentChapters(url)
}

source.getContentRecommendations = function (url: string): ContentPager {
    return contentRecommendations(url)
}

source.getSearchCapabilities = function (): ResultCapabilities<string, FeedType> {
    return new ResultCapabilities([Type.Feed.Mixed], [], [])
}

source.search = function (query: string): ContentPager {
    if (isBlank(query)) return new VideoPager([], false)
    return new ItemVideoPager(
        (startIndex) => api<ItemsResult>("GET", "/Items", searchQuery(query, "Movie,Episode,MusicVideo,Audio", startIndex)),
        (item) => toVideo(item, libraryOf(item)),
    )
}

source.searchPlaylists = function (query: string): PlaylistPager {
    if (isBlank(query)) return new PlaylistPager([], false)
    return new ItemPlaylistPager(
        (startIndex) => api<ItemsResult>("GET", "/Items", searchQuery(query, "Series,MusicAlbum,Playlist,BoxSet", startIndex)),
        (item) => toPlaylist(item, libraryOf(item)),
    )
}

source.searchChannels = function (query: string): ChannelPager {
    if (isBlank(query)) return new ChannelPager([], false)
    const needle = query.trim().toLowerCase()
    const matches = libraries().filter((library) => (library.Name ?? "").toLowerCase().includes(needle))
    const artists = artistsOrEmpty({ searchTerm: query, userId: userId(), limit: 50 })
    return new ChannelPager([...matches, ...artists].map(toChannel), false)
}

source.searchSuggestions = function (query: string): string[] {
    if (isBlank(query)) return []
    const hints = api<{ SearchHints?: { Name?: string }[] }>("GET", "/Search/Hints", { searchTerm: query, userId: userId(), limit: 10 })
    const names: string[] = []
    for (const hint of hints.SearchHints ?? []) {
        if (hint.Name && !names.includes(hint.Name)) names.push(hint.Name)
    }
    return names
}

source.getUserSubscriptions = function (): string[] {
    const favorites = artistsOrEmpty({ isFavorite: true, userId: userId() })
    return [...libraries(), ...favorites].map((item) => itemUrl(item.Id, "c"))
}

source.getUserPlaylists = function (): string[] {
    return userPlaylists()
}

;(source as JellyfinSource).getUserHistory = function (): VideoPager {
    return userHistory()
}

source.getPlaybackTracker = function (url: string): PlaybackTracker | null {
    return playbackTrackerFor(url)
}
