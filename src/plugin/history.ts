// The watch history. Grayjay imports it when it starts, so a video resumes where another Jellyfin app stopped.

import type { BaseItem, ItemsResult } from "../types.ts"
import { api } from "./api.ts"
import { PAGE_SIZE, TICKS_PER_SECOND } from "./constants.ts"
import { libraryOf, listQuery } from "./library.ts"
import { videoFields } from "./mapping.ts"
import { ItemVideoPager } from "./pagers.ts"

/** A video with its position. Grayjay ignores a video without a date. */
function toHistoryVideo(item: BaseItem): PlatformVideo {
    const { PlaybackPositionTicks, LastPlayedDate } = item.UserData ?? {}
    const played = Date.parse(LastPlayedDate ?? "")
    const fields: JellyfinHistoryVideoDef = {
        ...videoFields(item, libraryOf(item)),
        playbackTime: Math.floor((PlaybackPositionTicks ?? 0) / TICKS_PER_SECOND),
        ...(isNaN(played) ? {} : { playbackDate: Math.floor(played / 1000) }),
    }
    return new PlatformVideo(fields)
}

/** The videos that the user started and did not finish. The server gives the newest first, and Grayjay needs that order. */
export function userHistory(): VideoPager {
    return new ItemVideoPager(
        (startIndex) =>
            api<ItemsResult>("GET", "/UserItems/Resume", { ...listQuery(), mediaTypes: "Video", enableUserData: true, startIndex, limit: PAGE_SIZE }),
        toHistoryVideo,
    )
}
