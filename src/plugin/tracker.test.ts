import assert from "node:assert/strict"
import { test } from "vitest"
import { itemUrl } from "./links.ts"
import { resetState, state } from "./state.ts"
import { JellyfinPlaybackTracker } from "./tracker.ts"
import { base, detailsRoutes, jellyfin, movie, movieUrl, sent, trackerRoutes } from "../testing/helpers.ts"
import { installStub } from "../testing/stub.ts"

test("the tracker sends start, progress, and stopped", () => {
    const stub = installStub({ routes: trackerRoutes })
    const t = new JellyfinPlaybackTracker("i1", { mediaSourceId: "m1", playSessionId: "p1", playMethod: "Transcode" })
    t.onInit(0)
    t.onProgress(12.5, true)
    t.onProgress(12.5, false)
    t.onConcluded()
    assert.deepEqual(
        stub.requests.map((r) => new URL(r.url).pathname),
        ["/Sessions/Playing", "/Sessions/Playing/Progress", "/Sessions/Playing/Progress", "/Sessions/Playing/Stopped"],
    )
    const progress = sent(stub.requests[1])
    assert.deepEqual(
        [progress.ItemId, progress.PlaySessionId, progress.PositionTicks, progress.IsPaused, progress.EventName],
        ["i1", "p1", 125000000, false, "timeupdate"],
    )
    assert.equal(sent(stub.requests[2]).EventName, "pause")
    assert.equal(sent(stub.requests[3]).PositionTicks, 125000000)
})

test("the tracker bodies carry the session fields", () => {
    const stub = installStub({ routes: trackerRoutes })
    const t = new JellyfinPlaybackTracker("i1", { mediaSourceId: "m1", playSessionId: "p1", playMethod: "DirectPlay" })
    t.onInit(0)
    assert.deepEqual(sent(stub.requests[0]), {
        ItemId: "i1",
        MediaSourceId: "m1",
        PlaySessionId: "p1",
        PlayMethod: "DirectPlay",
        PositionTicks: 0,
        CanSeek: true,
    })
    assert.equal((t as unknown as { interval: number }).interval, 10000)
})

test("a failed report does not throw", () => {
    installStub({ routes: {} })
    const t = new JellyfinPlaybackTracker("i1", { mediaSourceId: "m1", playSessionId: "p1", playMethod: "Transcode" })
    assert.doesNotThrow(() => {
        t.onInit(0)
        t.onProgress(5, true)
        t.onConcluded()
    })
})

test("no tracker when the setting is off or the link is not a video", () => {
    installStub({ routes: base })
    assert.equal(jellyfin.getPlaybackTracker(itemUrl("unknown", "p")), null)
    assert.equal(jellyfin.getPlaybackTracker("https://other.test/x"), null)
    jellyfin.enable(plugin.config, { reportPlayback: "false", maxQuality: "0" }, null)
    state.playSessions.set("i1", { mediaSourceId: "m1", playSessionId: "p1", playMethod: "Transcode" })
    assert.equal(jellyfin.getPlaybackTracker(itemUrl("i1", "v")), null)
})

test("no tracker when the user is not signed in", () => {
    installStub({ loggedIn: false })
    jellyfin.enable(plugin.config, { reportPlayback: "true", maxQuality: "0" }, null)
    state.playSessions.set("i1", { mediaSourceId: "m1", playSessionId: "p1", playMethod: "Transcode" })
    assert.equal(jellyfin.getPlaybackTracker(itemUrl("i1", "v")), null)
})

test("a tracker comes back when the setting is on and the session is known", () => {
    installStub({ routes: trackerRoutes })
    jellyfin.enable(plugin.config, { reportPlayback: "true", maxQuality: "0" }, null)
    state.playSessions.set("i1", { mediaSourceId: "m1", playSessionId: "p1", playMethod: "DirectPlay" })
    assert.ok(jellyfin.getPlaybackTracker(itemUrl("i1", "v")) instanceof JellyfinPlaybackTracker)
})

test("reportPlayback accepts the real Grayjay forms and the string forms", () => {
    installStub({ routes: trackerRoutes })
    state.playSessions.set("i1", { mediaSourceId: "m1", playSessionId: "p1", playMethod: "DirectPlay" })
    const cases: [unknown, boolean][] = [
        [true, true],
        ["true", true],
        [false, false],
        ["false", false],
        [undefined, true],
        [null, true],
    ]
    for (const [value, on] of cases) {
        jellyfin.enable(plugin.config, { reportPlayback: value, maxQuality: 0 }, null)
        const tracker = jellyfin.getPlaybackTracker(itemUrl("i1", "v"))
        assert.equal(tracker instanceof JellyfinPlaybackTracker, on, String(value))
        assert.equal(tracker === null, !on, String(value))
    }
})

test("a tracker reports without a stored play session (another plugin instance)", () => {
    installStub({ routes: detailsRoutes("playbackinfo-direct.json") })
    jellyfin.getContentDetails(movieUrl())
    resetState()
    const stub = installStub({ routes: trackerRoutes })
    const tracker = jellyfin.getPlaybackTracker(movieUrl())
    assert.ok(tracker instanceof JellyfinPlaybackTracker)
    tracker.onInit(0)
    tracker.onProgress(5, true)
    tracker.onConcluded()
    assert.deepEqual(
        stub.requests.map((r) => new URL(r.url).pathname),
        ["/Sessions/Playing", "/Sessions/Playing/Progress", "/Sessions/Playing/Stopped"],
    )
    for (const request of stub.requests) {
        const body = sent(request)
        assert.equal(body.ItemId, movie.Id)
        assert.equal(body.MediaSourceId, movie.Id)
        assert.equal(body.PlayMethod, "DirectPlay")
        assert.ok(!("PlaySessionId" in body))
    }
})
