// The details of a video: its sources, subtitles, chapters, and the items to play after it.

import type { BaseItem, ItemsResult } from "../types.ts"
import { api, userId } from "./api.ts"
import { TICKS_PER_SECOND } from "./constants.ts"
import { libraryOf, listQuery } from "./library.ts"
import { kindOf, linkId } from "./links.ts"
import { describe, toVideo, videoFields } from "./mapping.ts"
import { ItemVideoPager } from "./pagers.ts"
import { deviceProfile, fetchPlaybackInfo, maxBitrate, platformName } from "./playback.ts"
import { buildSources, convertedSources, sourcesOfMedia, subtitlesOf } from "./sources.ts"
import { state } from "./state.ts"

/** The details of a video link. It keeps the play session for the tracker. */
export function contentDetails(url: string): PlatformContentDetails {
    const item = api<BaseItem>("GET", "/Items/" + encodeURIComponent(linkId(url)), { userId: userId() })
    if (kindOf(item) !== "v") throw new ScriptException("This Jellyfin item is not a video")
    state.currentItemId = item.Id
    const profile = deviceProfile(platformName(), maxBitrate())
    const info = fetchPlaybackInfo(item.Id, profile)
    const sources = buildSources(item, info)
    if (item.Type !== "Audio") sources.video.push(...convertedSources(item, info, profile))
    if (sources.video.length === 0 && sources.audio.length === 0) throw new UnavailableException("Jellyfin cannot play this item")
    const chosen = (info.MediaSources ?? []).find((media) => sourcesOfMedia(item, media).length > 0)
    if (chosen !== undefined) {
        state.playSessions.set(item.Id, {
            mediaSourceId: chosen.Id,
            playSessionId: info.PlaySessionId ?? "",
            playMethod: chosen.SupportsDirectPlay ? "DirectPlay" : chosen.SupportsDirectStream ? "DirectStream" : "Transcode",
        })
    }
    return new PlatformVideoDetails({
        ...videoFields(item, libraryOf(item)),
        description: describe(item),
        video: item.Type === "Audio" ? new UnMuxVideoSourceDescriptor([], sources.audio) : new VideoSourceDescriptor(sources.video),
        rating: new RatingLikes(0),
        subtitles: chosen === undefined ? [] : subtitlesOf(item, chosen),
        getContentRecommendations: (): ContentPager => similarPager(item),
    })
}

/** The chapters of a video link. The last chapter ends at the duration. */
export function contentChapters(url: string): JellyfinChapter[] {
    const item = api<BaseItem>("GET", "/Items/" + encodeURIComponent(linkId(url)), { userId: userId(), fields: "Chapters" })
    const chapters = item.Chapters ?? []
    const duration = (item.RunTimeTicks ?? 0) / TICKS_PER_SECOND
    return chapters.map((chapter, index) => {
        const next = chapters[index + 1]
        return {
            name: chapter.Name ?? "",
            timeStart: (chapter.StartPositionTicks ?? 0) / TICKS_PER_SECOND,
            timeEnd: next === undefined ? duration : (next.StartPositionTicks ?? 0) / TICKS_PER_SECOND,
            type: Type.Chapter.NORMAL,
        }
    })
}

/** The items to play after the item of a link. */
export function contentRecommendations(url: string): ItemVideoPager {
    return similarPager(api<BaseItem>("GET", "/Items/" + encodeURIComponent(linkId(url)), { userId: userId() }))
}

/** The items to play after an item. A track gets an instant mix, other items get similar items. The server gives one page. */
function similarPager(item: BaseItem): ItemVideoPager {
    const path = "/Items/" + encodeURIComponent(item.Id) + (item.Type === "Audio" ? "/InstantMix" : "/Similar")
    return new ItemVideoPager(
        () => {
            // An instant mix starts with the item itself, so the list leaves it out.
            const items = api<ItemsResult>("GET", path, { ...listQuery(), limit: 24 }).Items.filter((other) => other.Id !== item.Id)
            return { Items: items, TotalRecordCount: items.length }
        },
        (similar) => toVideo(similar, libraryOf(similar)),
    )
}
