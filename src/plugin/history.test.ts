import assert from "node:assert/strict"
import { test } from "vitest"
import type { AnyPager } from "../testing/helpers.ts"
import { base, jellyfin, page, urlsTo } from "../testing/helpers.ts"
import { installStub } from "../testing/stub.ts"
import { itemUrl } from "./links.ts"

type Watched = { url: string; playbackTime?: number; playbackDate?: number }
const item = (Id: string, UserData: { PlaybackPositionTicks?: number; LastPlayedDate?: string } = {}) => ({ Id, Type: "Movie", Name: Id, UserData })
const history = () => jellyfin.getUserHistory() as unknown as AnyPager

test("getUserHistory gives the position in seconds and the date in Unix time", () => {
    const watched = item("m1", { PlaybackPositionTicks: 6005000000, LastPlayedDate: "2023-11-14T22:13:20.1234567Z" })
    const stub = installStub({ routes: { ...base, "GET /UserItems/Resume": page([watched], 1) } })
    const [video] = history().results as Watched[]
    assert.equal(video?.url, itemUrl("m1", "v"))
    assert.equal(video?.playbackTime, 600)
    assert.equal(video?.playbackDate, 1700000000)
    const query = new URL(urlsTo(stub, "/UserItems/Resume")[0] ?? "").searchParams
    assert.equal(query.get("mediaTypes"), "Video")
    assert.equal(query.get("enableUserData"), "true")
})

test("getUserHistory leaves the date out if the server has no usable date", () => {
    const items = [item("m1"), item("m2", { PlaybackPositionTicks: 10000000 }), item("m3", { PlaybackPositionTicks: 10000000, LastPlayedDate: "x" })]
    installStub({ routes: { ...base, "GET /UserItems/Resume": page(items, 3) } })
    const results = history().results as Watched[]
    assert.deepEqual(
        results.map((video) => video.playbackDate),
        [undefined, undefined, undefined],
    )
    assert.equal(results[0]?.playbackTime, 0)
})

test("getUserHistory reads the next page from the end of the first", () => {
    const stub = installStub({ routes: { ...base, "GET /UserItems/Resume": page([item("m1"), item("m2")], 4) } })
    const pager = history()
    assert.equal(pager.hasMore, true)
    pager.nextPage()
    assert.equal(pager.hasMore, false)
    assert.deepEqual(
        urlsTo(stub, "/UserItems/Resume").map((url) => new URL(url).searchParams.get("startIndex")),
        ["0", "2"],
    )
})
