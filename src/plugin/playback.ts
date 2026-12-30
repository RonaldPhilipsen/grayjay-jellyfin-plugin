// Playback set-up: the settings, the device profile, the playback info request, and the sign-in of a stream.

import type { CodecProfile, DeviceProfile, PlaybackInfoResponse } from "../types.ts"
import { api, userId } from "./api.ts"
import { BITRATES, DIRECT, STREAM_AUTH_WAY } from "./constants.ts"
import { settings, state } from "./state.ts"

export function platformName(): "desktop" | "android" {
    return (bridge as { buildPlatform?: string }).buildPlatform === "android" ? "android" : "desktop"
}

/**
 * A Boolean option. Grayjay sends a boolean, and tests send "true" or "false".
 * Any other value, or none, gives the fallback (the default in JellyfinConfig.json).
 */
export function booleanSetting(name: string, fallback: boolean): boolean {
    const value = settings()[name]
    if (value === true || value === "true") return true
    if (value === false || value === "false") return false
    return fallback
}

/** A Dropdown option. Grayjay sends the index as a number, and tests send it as text. Other values give undefined. */
function indexSetting(name: string): number | undefined {
    const value = settings()[name]
    const index = typeof value === "number" ? value : typeof value === "string" && /^\d+$/.test(value) ? Number(value) : NaN
    return Number.isInteger(index) ? index : undefined
}

/** The highest bit rate that the `maxQuality` setting allows. */
export function maxBitrate(): number {
    const index = indexSetting("maxQuality")
    return index !== undefined && index >= 0 && index < BITRATES.length ? (BITRATES[index] ?? BITRATES[0] ?? 0) : (BITRATES[0] ?? 0)
}

/**
 * A converted HDR video is 1080p at most, because few servers can tone-map 4K in real time (tone mapping makes HDR colors correct
 * for SDR). `Container: "hls"` limits the rule to converted streams, so a direct stream keeps its full resolution.
 * If the range type is unknown, `IsRequired` makes the server skip the rule.
 */
const HDR_CONVERSION_LIMIT: CodecProfile = {
    Type: "Video",
    Container: "hls",
    SubContainer: "ts",
    Codec: "h264",
    ApplyConditions: [
        { Condition: "NotEquals", Property: "VideoRangeType", Value: "SDR", IsRequired: true },
        { Condition: "NotEquals", Property: "VideoRangeType", Value: "DOVIWithSDR", IsRequired: true },
    ],
    Conditions: [
        { Condition: "LessThanEqual", Property: "Width", Value: "1920", IsRequired: false },
        { Condition: "LessThanEqual", Property: "Height", Value: "1080", IsRequired: false },
    ],
}

export function deviceProfile(platform: "desktop" | "android", maxBitrate: number): DeviceProfile {
    const direct = DIRECT[platform]
    return {
        MaxStreamingBitrate: maxBitrate,
        DirectPlayProfiles: [
            { Type: "Video", ...direct.video },
            { Type: "Audio", ...direct.audio },
        ],
        TranscodingProfiles: [
            {
                Container: "ts",
                Type: "Video",
                VideoCodec: "h264",
                AudioCodec: "aac",
                Protocol: "hls",
                Context: "Streaming",
                MaxAudioChannels: "2",
                MinSegments: "1",
                BreakOnNonKeyFrames: true,
            },
            { Container: "ts", Type: "Audio", AudioCodec: "aac", Protocol: "hls", Context: "Streaming", MinSegments: "1", BreakOnNonKeyFrames: true },
        ],
        CodecProfiles: [HDR_CONVERSION_LIMIT],
        SubtitleProfiles: [{ Format: "vtt", Method: "External" }],
    }
}

/** `direct` false asks the server for a converted stream only, as jellyfin-web does after a player error. */
export function fetchPlaybackInfo(itemId: string, profile: DeviceProfile, direct = true): PlaybackInfoResponse {
    return api<PlaybackInfoResponse>("POST", "/Items/" + encodeURIComponent(itemId) + "/PlaybackInfo", undefined, {
        UserId: userId(),
        DeviceProfile: profile,
        MaxStreamingBitrate: profile.MaxStreamingBitrate,
        EnableDirectPlay: direct,
        EnableDirectStream: direct,
        EnableTranscoding: true,
    })
}

/** The access token. Way B needs it. The first call reads it from a transcoding address of the server. */
export function accessToken(): string {
    if (state.cachedToken !== undefined) return state.cachedToken
    if (state.currentItemId === undefined) throw new ScriptException("Jellyfin has no item to read an access token from")
    const profile = { ...deviceProfile(platformName(), maxBitrate()), DirectPlayProfiles: [] }
    const info = fetchPlaybackInfo(state.currentItemId, profile)
    for (const media of info.MediaSources ?? []) {
        const found = /[?&]ApiKey=([^&]+)/.exec(media.TranscodingUrl ?? "")
        if (found?.[1] !== undefined) {
            state.cachedToken = decodeURIComponent(found[1])
            return state.cachedToken
        }
    }
    throw new ScriptException("Jellyfin gave no access token")
}

/** The address without the `ApiKey` and `api_key` query values. It uses plain string work. */
function withoutToken(url: string): string {
    const mark = url.indexOf("?")
    if (mark < 0) return url
    const kept = url
        .slice(mark + 1)
        .split("&")
        .filter((pair) => {
            const key = pair.split("=")[0]?.toLowerCase() ?? ""
            return pair !== "" && key !== "apikey" && key !== "api_key"
        })
    return url.slice(0, mark) + (kept.length === 0 ? "" : "?" + kept.join("&"))
}

/** Way A: the login client signs in, so the address must not carry the token. Way B: the address carries the token. */
export function streamAuthFor(way: "A" | "B", url: string): { url: string; requestModifier?: JellyfinRequestModifier } {
    if (way === "A") return { url: withoutToken(url), requestModifier: { options: { applyAuthClient: http.getDefaultClient(true).clientId ?? "" } } }
    if (/[?&]ApiKey=/.test(url)) return { url }
    return { url: url + (url.includes("?") ? "&" : "?") + "ApiKey=" + encodeURIComponent(accessToken()) }
}

/** Adds the sign-in to the address of a stream. */
export function streamAuth(url: string): { url: string; requestModifier?: JellyfinRequestModifier } {
    return streamAuthFor(STREAM_AUTH_WAY, url)
}

/** The request modifier field of a source definition. It is absent if the address carries the sign-in. */
export function modifierOf(auth: { requestModifier?: JellyfinRequestModifier }): { requestModifier?: JellyfinRequestModifier } {
    return auth.requestModifier === undefined ? {} : { requestModifier: auth.requestModifier }
}
