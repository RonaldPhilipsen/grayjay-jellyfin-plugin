import assert from "node:assert/strict"
import { test } from "vitest"
import { STREAM_AUTH_WAY } from "./constants.ts"
import { resetState } from "./state.ts"
import { accessToken, deviceProfile, maxBitrate, streamAuth, streamAuthFor } from "./playback.ts"
import { buildSources } from "./sources.ts"
import type { Source } from "../testing/helpers.ts"
import { detailsRoutes, jellyfin, movie, movieUrl, playback } from "../testing/helpers.ts"
import { installStub } from "../testing/stub.ts"

test("the desktop profile has no mkv and no hevc", () => {
    installStub()
    const p = deviceProfile("desktop", 4000000)
    const video = p.DirectPlayProfiles.find((d) => d.Type === "Video")
    assert.ok(video !== undefined && !video.Container.includes("mkv") && !(video.VideoCodec ?? "").includes("hevc"))
    assert.equal(p.MaxStreamingBitrate, 4000000)
    assert.ok(
        deviceProfile("android", 1)
            .DirectPlayProfiles.find((d) => d.Type === "Video")
            ?.Container.includes("mkv"),
    )
    assert.deepEqual(p.SubtitleProfiles, [{ Format: "vtt", Method: "External" }])
    assert.equal(p.TranscodingProfiles.length, 2)
})

test("maxBitrate maps the maxQuality setting", () => {
    installStub()
    assert.equal(maxBitrate(), 120000000)
    for (const [setting, bitrate] of [
        ["0", 120000000],
        ["1", 10000000],
        [2, 4000000],
        ["3", 1500000],
        [0, 120000000],
        [1, 10000000],
        [3, 1500000],
        [9, 120000000],
        [-1, 120000000],
        [1.5, 120000000],
        ["9", 120000000],
        ["x", 120000000],
        ["", 120000000],
        [null, 120000000],
        [true, 120000000],
    ] as const) {
        jellyfin.enable({} as never, { maxQuality: setting } as never, null as never)
        assert.equal(maxBitrate(), bitrate, String(setting))
    }
})

test("streamAuth follows STREAM_AUTH_WAY", () => {
    installStub()
    const url = "https://jf.test/Videos/x/stream.mkv?Static=true"
    const result = streamAuth(url)
    if (STREAM_AUTH_WAY === "A") {
        assert.deepEqual(result, { url, requestModifier: { options: { applyAuthClient: "client-1" } } })
    } else {
        assert.equal(result.requestModifier, undefined)
        assert.match(result.url, /&ApiKey=/)
    }
})

test("way A leaves the address alone and way B adds the key once", () => {
    installStub({ routes: detailsRoutes({ MediaSources: [{ Id: "m", TranscodingUrl: "/videos/x/master.m3u8?ApiKey=tok1" }] }) })
    const url = "https://jf.test/Videos/x/stream.mkv?Static=true"
    assert.deepEqual(streamAuthFor("A", url), { url, requestModifier: { options: { applyAuthClient: "client-1" } } })
    resetState()
    jellyfin.getContentDetails(movieUrl())
    assert.equal(streamAuthFor("B", url).url, url + "&ApiKey=tok1")
    assert.equal(streamAuthFor("B", url).requestModifier, undefined)
    const keyed = "https://jf.test/videos/x/master.m3u8?ApiKey=other"
    assert.equal(streamAuthFor("B", keyed).url, keyed)
})

test("accessToken reads ApiKey from a transcoding address with no direct play profile, and keeps it", () => {
    const stub = installStub({ routes: detailsRoutes({ MediaSources: [{ Id: "m", TranscodingUrl: "/videos/x/master.m3u8?a=1&ApiKey=tok1&b=2" }] }) })
    assert.throws(() => accessToken(), ScriptException)
    jellyfin.getContentDetails(movieUrl())
    assert.equal(accessToken(), "tok1")
    assert.equal(accessToken(), "tok1")
    assert.equal(jellyfin.saveState(), JSON.stringify({ userId: "u1", accessToken: "tok1" }))
    const posts = stub.requests.filter((r) => r.method === "POST")
    const profile = JSON.parse(posts.at(-1)?.body ?? "{}") as { DeviceProfile: { DirectPlayProfiles: unknown[] } }
    assert.deepEqual(profile.DeviceProfile.DirectPlayProfiles, [])
    jellyfin.enable({} as never, {} as never, JSON.stringify({ userId: "u1", accessToken: "tok2" }))
    assert.equal(accessToken(), "tok2")
})

test("way A removes the access token from a stream address", () => {
    installStub()
    const clean = (url: string) => streamAuthFor("A", url).url
    assert.equal(clean("https://jf.test/videos/x/master.m3u8?a=1&ApiKey=tok&b=2"), "https://jf.test/videos/x/master.m3u8?a=1&b=2")
    assert.equal(clean("https://jf.test/videos/x/master.m3u8?ApiKey=tok&b=2"), "https://jf.test/videos/x/master.m3u8?b=2")
    assert.equal(clean("https://jf.test/videos/x/master.m3u8?a=1&api_key=tok"), "https://jf.test/videos/x/master.m3u8?a=1")
    assert.equal(clean("https://jf.test/videos/x/master.m3u8?ApiKey=tok"), "https://jf.test/videos/x/master.m3u8")
    assert.equal(clean("https://jf.test/videos/x/master.m3u8?ApiKey=tok&api_key=tok"), "https://jf.test/videos/x/master.m3u8")
    assert.equal(clean("https://jf.test/videos/x/stream.mkv?Static=true"), "https://jf.test/videos/x/stream.mkv?Static=true")
    assert.equal(clean("https://jf.test/videos/x/stream.mkv"), "https://jf.test/videos/x/stream.mkv")
    const hls = buildSources(movie, playback("playbackinfo-convert.json")).video[0] as unknown as Source
    assert.ok(!/ApiKey|api_key/i.test(hls.url))
    assert.ok(!/\?&|&&|[?&]$/.test(hls.url))
    assert.match(hls.url, /PlaySessionId=/)
    assert.equal(streamAuthFor("B", "https://jf.test/x?ApiKey=tok").url, "https://jf.test/x?ApiKey=tok")
})

test("the HLS profiles have MinSegments and BreakOnNonKeyFrames", () => {
    installStub()
    for (const profile of deviceProfile("android", 1).TranscodingProfiles) {
        assert.equal(profile.MinSegments, "1")
        assert.equal(profile.BreakOnNonKeyFrames, true)
    }
})

test("a converted HDR video is 1080p at most on each platform", () => {
    installStub()
    for (const platform of ["desktop", "android"] as const) {
        assert.deepEqual(deviceProfile(platform, 1).CodecProfiles, [
            {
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
            },
        ])
    }
})

test("the HDR limit names the protocol, container, and codec of the video conversion", () => {
    installStub()
    const profile = deviceProfile("desktop", 1)
    const conversion = profile.TranscodingProfiles.find((p) => p.Type === "Video")
    const limit = profile.CodecProfiles[0]
    assert.deepEqual([limit?.Container, limit?.SubContainer, limit?.Codec], [conversion?.Protocol, conversion?.Container, conversion?.VideoCodec])
})
