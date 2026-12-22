import assert from "node:assert/strict"
import { test } from "vitest"
import { itemUrl } from "./links.ts"
import { resetState, state } from "./state.ts"
import { accessToken } from "./playback.ts"
import { buildSources } from "./sources.ts"
import type { AnyPager, Source } from "../testing/helpers.ts"
import { base, detailsRoutes, episode, jellyfin, movie, movieUrl, page, playback, playbackByDirect, track, urlsTo, view } from "../testing/helpers.ts"
import { installStub } from "../testing/stub.ts"
import type { BaseItem, PlaybackInfoResponse } from "../types.ts"

test("a track returns an unmuxed descriptor with audio sources", () => {
    installStub({ routes: detailsRoutes("playbackinfo-audio.json", track) })
    const details = jellyfin.getContentDetails(itemUrl(track.Id, "v")) as unknown as {
        video: { plugin_type: string; videoSources: unknown[]; audioSources: Source[] }
    }
    assert.equal(details.video.plugin_type, "UnMuxVideoSourceDescriptor")
    assert.deepEqual(details.video.videoSources, [])
    assert.equal(details.video.audioSources.length, 1)
})

test("a file with only picture subtitles has no subtitles", () => {
    installStub({ routes: detailsRoutes("playbackinfo-convert.json") })
    assert.deepEqual((jellyfin.getContentDetails(movieUrl()) as unknown as { subtitles: unknown[] }).subtitles, [])
})

test("a text subtitle is listed and can be fetched with authentication", () => {
    const info = playback("playbackinfo-direct.json")
    const withText: PlaybackInfoResponse = {
        ...info,
        MediaSources: (info.MediaSources ?? []).map((m) => ({
            ...m,
            MediaStreams: [...(m.MediaStreams ?? []), { Type: "Subtitle", Index: 7, Language: "eng", DisplayTitle: "English", IsTextSubtitleStream: true }],
        })),
    }
    const mediaSourceId = info.MediaSources?.[0]?.Id ?? ""
    const subtitlePath = "GET /Videos/" + movie.Id + "/" + mediaSourceId + "/Subtitles/7/Stream.vtt"
    const stub = installStub({ routes: { ...detailsRoutes(withText), [subtitlePath]: { code: 200, body: "WEBVTT" } } })
    const subtitles = (
        jellyfin.getContentDetails(movieUrl()) as unknown as { subtitles: { name: string; format: string; url: string; getSubtitles(): string }[] }
    ).subtitles
    assert.equal(subtitles.length, 1)
    assert.equal(subtitles[0]?.name, "English")
    assert.equal(subtitles[0]?.format, "text/vtt")
    assert.equal(subtitles[0]?.url, "https://jf.test/Videos/" + movie.Id + "/" + mediaSourceId + "/Subtitles/7/Stream.vtt")
    assert.equal(subtitles[0]?.getSubtitles(), "WEBVTT")
    assert.equal(stub.requests.at(-1)?.auth, true)
})

test("a subtitle without a language uses its title, then the codec, then its number", () => {
    const info = playback("playbackinfo-direct.json")
    const streams = [
        { Type: "Subtitle", Index: 7, DisplayTitle: "Undefined - ASS", Codec: "ass", IsTextSubtitleStream: true },
        {
            Type: "Subtitle",
            Index: 8,
            Language: "und",
            DisplayTitle: "Signs - Undefined - SUBRIP",
            Title: "Signs",
            Codec: "subrip",
            IsTextSubtitleStream: true,
        },
        { Type: "Subtitle", Index: 9, Language: "und", DisplayTitle: "Und", IsTextSubtitleStream: true },
        { Type: "Subtitle", Index: 10, Language: "eng", DisplayTitle: "English - SUBRIP", Title: "Full", Codec: "subrip", IsTextSubtitleStream: true },
        { Type: "Subtitle", Index: 11, Language: "eng", Codec: "subrip", IsTextSubtitleStream: true },
    ]
    const withText: PlaybackInfoResponse = {
        ...info,
        MediaSources: (info.MediaSources ?? []).map((m) => ({ ...m, MediaStreams: [...(m.MediaStreams ?? []), ...streams] })),
    }
    installStub({ routes: detailsRoutes(withText) })
    const subtitles = (jellyfin.getContentDetails(movieUrl()) as unknown as { subtitles: { name: string }[] }).subtitles
    assert.deepEqual(
        subtitles.map((s) => s.name),
        ["ASS", "Signs", "Subtitles 9", "English - SUBRIP", "Subtitles 11"],
    )
})

test("no source throws UnavailableException without an address in the message", () => {
    installStub({ routes: detailsRoutes({ MediaSources: [], PlaySessionId: "p" }) })
    assert.throws(() => jellyfin.getContentDetails(movieUrl()), UnavailableException)
    assert.throws(
        () => jellyfin.getContentDetails(movieUrl()),
        (e: Error) => e.message === "Jellyfin cannot play this item",
    )
})

test("getContentDetails keeps the play session for the tracker", () => {
    installStub({ routes: detailsRoutes("playbackinfo-convert.json") })
    jellyfin.getContentDetails(movieUrl())
    const session = state.playSessions.get(movie.Id)
    assert.equal(session?.playMethod, "Transcode")
    assert.equal(session?.mediaSourceId, "42bc3577192d050dd9f5985ca6e499ac")
    assert.equal(session?.playSessionId, playback("playbackinfo-convert.json").PlaySessionId)
    installStub({ routes: detailsRoutes("playbackinfo-direct.json") })
    jellyfin.getContentDetails(movieUrl())
    assert.equal(state.playSessions.get(movie.Id)?.playMethod, "DirectPlay")
})

test("getContentDetails posts the profile and returns the description and rating", () => {
    const stub = installStub({ platform: "android", routes: detailsRoutes("playbackinfo-direct.json") })
    const details = jellyfin.getContentDetails(movieUrl()) as unknown as {
        description: string
        rating: { likes: number }
        name: string
        video: { videoSources: Source[] }
    }
    const post = stub.requests.find((r) => r.method === "POST")
    const body = JSON.parse(post?.body ?? "{}") as {
        UserId: string
        EnableDirectPlay: boolean
        MaxStreamingBitrate: number
        DeviceProfile: { DirectPlayProfiles: { Container: string }[] }
    }
    assert.equal(body.UserId, "u1")
    assert.equal(body.EnableDirectPlay, true)
    assert.equal(body.MaxStreamingBitrate, 120000000)
    assert.ok(body.DeviceProfile.DirectPlayProfiles[0]?.Container.includes("mkv"))
    assert.equal(details.description, "Overview text.\n\n1957\n8.582")
    assert.equal(details.rating.likes, 0)
    assert.equal(details.name, "Movie 1")
    assert.equal(details.video.videoSources.length, 1)
})

test("the description leaves out missing values and lists the genres", () => {
    const item: BaseItem = { ...movie, Genres: ["Drama", "Crime"] }
    delete item.Overview
    delete item.ProductionYear
    delete item.CommunityRating
    installStub({ routes: detailsRoutes("playbackinfo-direct.json", item) })
    assert.equal((jellyfin.getContentDetails(movieUrl()) as unknown as { description: string }).description, "Drama, Crime")
})

test("a link to a series is not a video", () => {
    installStub({ routes: { ...base, "GET /Items/s1": { code: 200, body: { Id: "s1", Type: "Series" } } } })
    assert.throws(
        () => jellyfin.getContentDetails(itemUrl("s1", "v")),
        (e: Error) => e.message === "This Jellyfin item is not a video",
    )
})

test("the last chapter ends at the duration", () => {
    installStub({
        routes: {
            ...base,
            ["GET /Items/" + movie.Id]: {
                code: 200,
                body: {
                    ...movie,
                    RunTimeTicks: 600000000,
                    Chapters: [
                        { Name: "A", StartPositionTicks: 0 },
                        { Name: "B", StartPositionTicks: 300000000 },
                    ],
                },
            },
        },
    })
    const chapters = jellyfin.getContentChapters(movieUrl())
    assert.deepEqual(
        chapters.map((c) => [c.timeStart, c.timeEnd]),
        [
            [0, 30],
            [30, 60],
        ],
    )
    assert.deepEqual(
        chapters.map((c) => [c.name, c.type]),
        [
            ["A", 0],
            ["B", 0],
        ],
    )
})

test("an item without chapters has an empty chapter list", () => {
    installStub({ routes: { ...base, ["GET /Items/" + movie.Id]: { code: 200, body: movie } } })
    assert.deepEqual(jellyfin.getContentChapters(movieUrl()), [])
})

test("recommendations request similar items with limit 24", () => {
    const stub = installStub({
        routes: { ...base, ["GET /Items/" + movie.Id]: { code: 200, body: movie }, ["GET /Items/" + movie.Id + "/Similar"]: page([episode], 1) },
    })
    const pager = jellyfin.getContentRecommendations(movieUrl()) as unknown as AnyPager
    assert.equal(pager.results.length, 1)
    assert.equal(pager.hasMore, false)
    assert.match(stub.requests.find((r) => r.url.includes("/Similar"))?.url ?? "", /\/Items\/[^/]+\/Similar\?.*limit=24/)
})

test("a copied link works for a movie without the gj marker", () => {
    installStub({ routes: detailsRoutes("playbackinfo-direct.json") })
    const details = jellyfin.getContentDetails("https://jf.test/web/#/details?id=" + movie.Id + "&serverId=1") as unknown as { name: string }
    assert.equal(details.name, "Movie 1")
})

test("recommendations for a track use the instant mix, other items use similar", () => {
    const routes = {
        ...base,
        ["GET /Items/" + track.Id]: { code: 200, body: track },
        ["GET /Items/" + track.Id + "/InstantMix"]: page([track], 1),
        ["GET /Items/" + movie.Id]: { code: 200, body: movie },
        ["GET /Items/" + movie.Id + "/Similar"]: page([episode], 1),
    }
    const stub = installStub({ routes })
    jellyfin.getContentRecommendations(itemUrl(track.Id, "v"))
    const mix = urlsTo(stub, "/Items/" + track.Id + "/InstantMix")
    assert.equal(mix.length, 1)
    assert.match(mix[0] ?? "", /userId=u1.*limit=24|limit=24.*userId=u1/)
    assert.equal(urlsTo(stub, "/Items/" + track.Id + "/Similar").length, 0)
    jellyfin.getContentRecommendations(itemUrl(movie.Id, "v"))
    assert.equal(urlsTo(stub, "/Items/" + movie.Id + "/Similar").length, 1)
    assert.equal(urlsTo(stub, "/Items/" + movie.Id + "/InstantMix").length, 0)
})

test("a direct video without a converted address asks again and adds the converted source", () => {
    const stub = installStub({
        routes: {
            ...detailsRoutes("playbackinfo-direct.json"),
            ["POST /Items/" + movie.Id + "/PlaybackInfo"]: playbackByDirect(playback("playbackinfo-direct.json"), {
                code: 200,
                body: playback("playbackinfo-convert.json"),
            }),
        },
    })
    const details = jellyfin.getContentDetails(movieUrl()) as unknown as { video: { videoSources: Source[] } }
    assert.deepEqual(
        details.video.videoSources.map((v) => v.name),
        ["Version 1 (direct)", "Converted"],
    )
    assert.match(details.video.videoSources[1]?.url ?? "", /master\.m3u8/)
    const posts = stub.requests
        .filter((r) => r.method === "POST")
        .map((r) => JSON.parse(r.body ?? "{}") as { EnableDirectPlay: boolean; EnableDirectStream: boolean })
    assert.deepEqual(
        posts.map((p) => [p.EnableDirectPlay, p.EnableDirectStream]),
        [
            [true, true],
            [false, false],
        ],
    )
    assert.equal(state.playSessions.get(movie.Id)?.playSessionId, playback("playbackinfo-direct.json").PlaySessionId)
})

test("the direct source has priority so that Grayjay plays it by default, and the converted one has not", () => {
    installStub({
        routes: {
            ...detailsRoutes("playbackinfo-direct.json"),
            ["POST /Items/" + movie.Id + "/PlaybackInfo"]: playbackByDirect(playback("playbackinfo-direct.json"), {
                code: 200,
                body: playback("playbackinfo-convert.json"),
            }),
        },
    })
    const details = jellyfin.getContentDetails(movieUrl()) as unknown as { video: { videoSources: (Source & { priority?: boolean })[] } }
    assert.deepEqual(
        details.video.videoSources.map((v) => [v.name, v.priority === true]),
        [
            ["Version 1 (direct)", true],
            ["Converted", false],
        ],
    )
})

test("a failed or empty second request keeps the direct source alone", () => {
    for (const converted of [
        { code: 500, body: "" },
        { code: 200, body: playback("playbackinfo-direct.json") },
        { code: 200, body: {} },
    ]) {
        resetState()
        installStub({
            routes: {
                ...detailsRoutes("playbackinfo-direct.json"),
                ["POST /Items/" + movie.Id + "/PlaybackInfo"]: playbackByDirect(playback("playbackinfo-direct.json"), converted),
            },
        })
        const details = jellyfin.getContentDetails(movieUrl()) as unknown as { video: { videoSources: Source[] } }
        assert.deepEqual(
            details.video.videoSources.map((v) => v.name),
            ["Version 1 (direct)"],
            String(converted.code),
        )
    }
})

test("a track does not ask for a converted source", () => {
    const stub = installStub({ routes: detailsRoutes("playbackinfo-audio.json", track) })
    jellyfin.getContentDetails(itemUrl(track.Id, "v"))
    assert.equal(stub.requests.filter((r) => r.method === "POST").length, 1)
})

test("the play method is DirectStream when only direct stream is allowed", () => {
    const info: PlaybackInfoResponse = {
        PlaySessionId: "p",
        MediaSources: [{ Id: "m", Container: "mkv", SupportsDirectPlay: false, SupportsDirectStream: true, TranscodingUrl: "/videos/x/master.m3u8?a=1" }],
    }
    installStub({ routes: detailsRoutes(info) })
    jellyfin.getContentDetails(movieUrl())
    assert.equal(state.playSessions.get(movie.Id)?.playMethod, "DirectStream")
})

test("the instant mix leaves out the current track", () => {
    installStub({
        routes: {
            ...base,
            ["GET /Items/" + track.Id]: { code: 200, body: track },
            ["GET /Items/" + track.Id + "/InstantMix"]: page([track, { ...track, Id: "t2" }], 2),
        },
    })
    const pager = jellyfin.getContentRecommendations(itemUrl(track.Id, "v")) as unknown as AnyPager
    assert.deepEqual(
        pager.results.map((r) => view(r).url),
        [itemUrl("t2", "v")],
    )
    assert.equal(pager.hasMore, false)
})

test("a reply without MediaSources cannot play", () => {
    installStub({ routes: detailsRoutes({ PlaySessionId: "p" } as PlaybackInfoResponse) })
    assert.throws(
        () => jellyfin.getContentDetails(movieUrl()),
        (e: Error) => e instanceof UnavailableException && e.message === "Jellyfin cannot play this item",
    )
    resetState()
    installStub({ routes: detailsRoutes({ PlaySessionId: "p" } as PlaybackInfoResponse) })
    assert.throws(() => accessToken(), ScriptException)
    assert.deepEqual(buildSources(movie, {} as PlaybackInfoResponse), { video: [], audio: [] })
})
