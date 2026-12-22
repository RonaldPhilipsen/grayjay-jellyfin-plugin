import assert from "node:assert/strict"
import { test } from "vitest"
import { buildSources } from "./sources.ts"
import type { Source } from "../testing/helpers.ts"
import { movie, playback, track } from "../testing/helpers.ts"
import { installStub } from "../testing/stub.ts"
import type { PlaybackInfoResponse } from "../types.ts"

test("a reply with conversion only gives one HLS source", () => {
    installStub()
    const { video } = buildSources(movie, playback("playbackinfo-convert.json"))
    assert.equal(video.length, 1)
    assert.match((video[0] as unknown as Source).url, /^https:\/\/jf\.test\/videos\/.*master\.m3u8/)
    assert.equal((video[0] as unknown as Source).name, "Converted")
})

test("a reply with direct play and no TranscodingUrl gives one direct source", () => {
    installStub()
    const { video } = buildSources(movie, playback("playbackinfo-direct.json"))
    assert.equal(video.length, 1)
    const direct = video[0] as unknown as Source & { width: number; height: number; codec: string; bitrate: number }
    assert.match(direct.url, /\/Videos\/[^/]+\/stream\.\w+\?Static=true&mediaSourceId=/)
    assert.match(direct.url, /&Tag=d4c7670c7122e4dfc359dddb79d994ca$/)
    assert.equal(direct.name, "Version 1 (direct)")
    assert.deepEqual([direct.width, direct.height, direct.codec], [3840, 2160, "hevc"])
    assert.ok(direct.bitrate > 0)
})

test("a track gives audio sources only", () => {
    installStub()
    const { video, audio } = buildSources(track, playback("playbackinfo-audio.json"))
    assert.equal(video.length, 0)
    assert.match((audio[0] as unknown as Source).url, /\/Audio\//)
})

test("the container of a source is a MIME type and the address keeps the server value", () => {
    installStub()
    const direct = buildSources(movie, playback("playbackinfo-direct.json")).video[0] as unknown as Source & { container: string }
    assert.equal(direct.container, "video/x-matroska")
    assert.match(direct.url, /\/stream\.mkv\?/)
    const audio = buildSources(track, playback("playbackinfo-audio.json")).audio[0] as unknown as Source & { container: string }
    assert.equal(audio.container, "audio/flac")
    const list: PlaybackInfoResponse = { MediaSources: [{ Id: "m", Container: "mov,mp4,m4a", SupportsDirectPlay: true }] }
    const mov = buildSources(movie, list).video[0] as unknown as Source & { container: string }
    assert.equal(mov.container, "video/quicktime")
    assert.match(mov.url, /\/stream\.mov,mp4,m4a\?/)
    const m4a: PlaybackInfoResponse = { MediaSources: [{ Id: "m", Container: "m4a", SupportsDirectPlay: true }] }
    assert.equal((buildSources(track, m4a).audio[0] as unknown as { container: string }).container, "audio/mp4")
})

test("a converted-only video has no priority source", () => {
    installStub()
    const { video } = buildSources(movie, playback("playbackinfo-convert.json"))
    assert.deepEqual(
        video.map((v) => (v as { priority?: boolean }).priority === true),
        [false],
    )
})

test("a direct source without a name uses the container, then the item name", () => {
    installStub()
    const one = (media: PlaybackInfoResponse["MediaSources"]) =>
        (buildSources(movie, { MediaSources: media } as PlaybackInfoResponse).video[0] as unknown as Source).name
    assert.equal(one([{ Id: "m", Container: "mkv", SupportsDirectPlay: true }]), "mkv (direct)")
    assert.equal(one([{ Id: "m", SupportsDirectPlay: true }]), "Movie 1 (direct)")
})
