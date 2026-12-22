// The playback tracker. The class extends a Grayjay global, so the global must exist when this module loads.

import { api } from "./api.ts"
import { linkIs, parseItemUrl } from "./links.ts"
import { booleanSetting } from "./playback.ts"
import { state } from "./state.ts"

/** Tells the server how far the user is in an item, so Continue Watching works. */
export class JellyfinPlaybackTracker extends PlaybackTracker {
    private readonly itemId: string
    private readonly session: { mediaSourceId: string; playSessionId?: string; playMethod: string }
    private lastSeconds = 0

    /** Without `playSessionId`, the reports leave out the `PlaySessionId` field. */
    constructor(itemId: string, session: { mediaSourceId: string; playSessionId?: string; playMethod: string }) {
        super(10000)
        this.itemId = itemId
        this.session = session
    }

    override onInit(seconds: number): void {
        this.lastSeconds = seconds
        this.report("/Sessions/Playing", seconds, {})
    }

    override onProgress(seconds: number, isPlaying: boolean): void {
        this.lastSeconds = seconds
        this.report("/Sessions/Playing/Progress", seconds, { IsPaused: !isPlaying, EventName: isPlaying ? "timeupdate" : "pause" })
    }

    override onConcluded(): void {
        this.report("/Sessions/Playing/Stopped", this.lastSeconds, {})
    }

    /** A failed report must not stop playback, so it only logs the path. */
    private report(path: string, seconds: number, extra: Record<string, unknown>): void {
        try {
            api<unknown>("POST", path, undefined, {
                ItemId: this.itemId,
                MediaSourceId: this.session.mediaSourceId,
                ...(this.session.playSessionId === undefined ? {} : { PlaySessionId: this.session.playSessionId }),
                PlayMethod: this.session.playMethod,
                PositionTicks: Math.round(seconds * 10000000),
                CanSeek: true,
                ...extra,
            })
        } catch {
            log("Jellyfin progress report failed: " + path)
        }
    }
}

/** The tracker of a video link, or null if the setting is off, the user is signed out, or the link is not a video. */
export function playbackTrackerFor(url: string): PlaybackTracker | null {
    if (!booleanSetting("reportPlayback", true) || !bridge.isLoggedIn()) return null
    const link = parseItemUrl(url)
    if (link === null) return null
    const session = state.playSessions.get(link.id)
    if (session !== undefined) return new JellyfinPlaybackTracker(link.id, session)
    // Grayjay can ask another plugin instance for the tracker, and that instance has no play session.
    // The server accepts a report without a play session. A new PlaybackInfo request would open a second session.
    if (!linkIs(url, "v", true)) return null
    return new JellyfinPlaybackTracker(link.id, { mediaSourceId: link.id, playMethod: "DirectPlay" })
}
