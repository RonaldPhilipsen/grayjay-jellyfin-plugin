// The playback sources of an item and its subtitles.

import type { BaseItem, DeviceProfile, MediaSourceInfo, MediaStream, PlaybackInfoResponse } from "../types.ts"
import { baseUrl } from "./api.ts"
import { TICKS_PER_SECOND } from "./constants.ts"
import { fetchPlaybackInfo, modifierOf, streamAuth } from "./playback.ts"

export type BuiltSource = { video: IVideoSource[]; audio: IAudioSource[] }

/** The MIME type of a container, as `getMimeType` in jellyfin-web does it. A comma list uses its first entry. */
function mimeType(type: "audio" | "video", container: string | undefined): string {
    const first = (container ?? "").split(",")[0]?.trim().toLowerCase() ?? ""
    const special: Record<string, string> =
        type === "audio"
            ? { opus: "audio/ogg", webma: "audio/webm", m4a: "audio/mp4" }
            : { mkv: "video/x-matroska", m4v: "video/mp4", mov: "video/quicktime", mpg: "video/mpeg", flv: "video/x-flv" }
    return Object.prototype.hasOwnProperty.call(special, first) ? (special[first] ?? "") : type + "/" + first
}

function durationOf(item: BaseItem, media: MediaSourceInfo): number {
    return Math.floor((media.RunTimeTicks ?? item.RunTimeTicks ?? 0) / TICKS_PER_SECOND)
}

/** The HLS source of a transcoding address. */
function hlsSource(item: BaseItem, media: MediaSourceInfo, transcodingUrl: string): HLSSource {
    const auth = streamAuth(baseUrl() + transcodingUrl)
    const def: JellyfinHLSSourceDef = { name: "Converted", duration: durationOf(item, media), url: auth.url, ...modifierOf(auth) }
    return new HLSSource(def as unknown as IHLSSourceDef)
}

/**
 * A video with a direct source and no transcoding address gets a converted source too, in case the device cannot decode the file.
 * One more PlaybackInfo request asks for it. A failure gives no extra source. The play session of the first reply stays.
 */
export function convertedSources(item: BaseItem, info: PlaybackInfoResponse, profile: DeviceProfile): IVideoSource[] {
    const media = info.MediaSources ?? []
    if (!media.some((m) => m.SupportsDirectPlay || m.SupportsDirectStream) || media.some((m) => m.TranscodingUrl)) return []
    try {
        const result: IVideoSource[] = []
        for (const converted of fetchPlaybackInfo(item.Id, profile, false).MediaSources ?? []) {
            if (converted.TranscodingUrl) result.push(hlsSource(item, converted, converted.TranscodingUrl))
        }
        return result
    } catch {
        log("Jellyfin converted source failed: /PlaybackInfo")
        return []
    }
}

/** The sources of one media source: a direct one if the server allows it, and an HLS one if it has a transcoding address. */
export function sourcesOfMedia(item: BaseItem, media: MediaSourceInfo): (IVideoSource | IAudioSource)[] {
    const isTrack = item.Type === "Audio"
    const streams = media.MediaStreams ?? []
    const videoStream = streams.find((stream) => stream.Type === "Video")
    const audioStream = streams.find((stream) => stream.Type === "Audio")
    const duration = durationOf(item, media)
    const result: (IVideoSource | IAudioSource)[] = []
    if (media.SupportsDirectPlay || media.SupportsDirectStream) {
        const address =
            baseUrl() +
            (isTrack ? "/Audio/" : "/Videos/") +
            encodeURIComponent(item.Id) +
            "/stream." +
            (media.Container ?? "") +
            "?Static=true&mediaSourceId=" +
            encodeURIComponent(media.Id) +
            (media.ETag ? "&Tag=" + encodeURIComponent(media.ETag) : "")
        const auth = streamAuth(address)
        const label = media.Name || media.Container || item.Name
        const name = label ? label + " (direct)" : "Direct"
        if (isTrack) {
            const def: JellyfinAudioUrlSourceDef = {
                name,
                bitrate: media.Bitrate ?? audioStream?.BitRate ?? 0,
                container: mimeType("audio", media.Container),
                codec: audioStream?.Codec ?? "",
                duration,
                url: auth.url,
                language: Language.UNKNOWN,
                ...modifierOf(auth),
            }
            result.push(new AudioUrlSource(def as unknown as IAudioUrlSourceDef))
        } else {
            const def: JellyfinVideoUrlSourceDef = {
                width: videoStream?.Width ?? 0,
                height: videoStream?.Height ?? 0,
                container: mimeType("video", media.Container),
                codec: videoStream?.Codec ?? "",
                name,
                bitrate: media.Bitrate ?? videoStream?.BitRate ?? 0,
                duration,
                url: auth.url,
                ...modifierOf(auth),
            }
            // Grayjay plays a source with `priority` by default; without it the 0x0 HLS source can win.
            // Grayjay's VideoUrlSource constructor does not copy `priority`, so it is set on the object.
            const direct = new VideoUrlSource(def as unknown as IVideoUrlSourceDef)
            ;(direct as { priority?: boolean }).priority = true
            result.push(direct)
        }
    }
    if (media.TranscodingUrl) result.push(hlsSource(item, media, media.TranscodingUrl))
    return result
}

export function buildSources(item: BaseItem, info: PlaybackInfoResponse): BuiltSource {
    const built: BuiltSource = { video: [], audio: [] }
    for (const media of info.MediaSources ?? []) {
        for (const found of sourcesOfMedia(item, media)) {
            if (item.Type === "Audio") built.audio.push(found as IAudioSource)
            else built.video.push(found as IVideoSource)
        }
    }
    return built
}

/**
 * The name of a subtitle track. jellyfin-web shows `DisplayTitle`, but without a language the server starts it with "Undefined".
 * Then the name is the title, else the codec, else the track number.
 */
function subtitleName(stream: MediaStream): string {
    const language = (stream.Language ?? "").toLowerCase()
    if (language !== "" && language !== "und") return stream.DisplayTitle || "Subtitles " + stream.Index
    return stream.Title || (stream.Codec ?? "").toUpperCase() || "Subtitles " + stream.Index
}

/** The text subtitles of a media source. Picture subtitles cannot be converted, so the list leaves them out. */
export function subtitlesOf(item: BaseItem, media: MediaSourceInfo): ISubtitleSource[] {
    const result: ISubtitleSource[] = []
    for (const stream of media.MediaStreams ?? []) {
        if (stream.Type !== "Subtitle" || stream.IsTextSubtitleStream !== true || stream.Index === undefined) continue
        const address = baseUrl() + "/Videos/" + encodeURIComponent(item.Id) + "/" + encodeURIComponent(media.Id) + "/Subtitles/" + stream.Index + "/Stream.vtt"
        result.push({
            name: subtitleName(stream),
            url: address,
            format: "text/vtt",
            getSubtitles: () => {
                const response = http.GET(streamAuth(address).url, {}, true)
                if (!response.isOk) throw new ScriptException("Jellyfin could not load the subtitles (" + response.code + ")")
                return response.body
            },
        })
    }
    return result
}
