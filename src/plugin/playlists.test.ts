import assert from "node:assert/strict"
import { test } from "vitest"
import { itemUrl } from "./links.ts"
import { resetState } from "./state.ts"
import type { AnyPager } from "../testing/helpers.ts"
import { album, base, episode, jellyfin, lastItemsUrl, lastUrl, page, series, track } from "../testing/helpers.ts"
import { installStub } from "../testing/stub.ts"

test("a series playlist asks for all episodes", () => {
    const stub = installStub({ routes: { ...base, "GET /Items/s1": { code: 200, body: series }, "GET /Shows/s1/Episodes": page([episode], 1) } })
    const details = jellyfin.getPlaylist(itemUrl("s1", "p")) as unknown as { contents: AnyPager; name: string; videoCount: number }
    assert.equal(details.contents.results.length, 1)
    assert.equal(details.name, "Show 1")
    assert.ok(stub.requests.some((r) => r.url.includes("/Shows/s1/Episodes")))
})

test("a season playlist asks the show for the episodes of the season", () => {
    const stub = installStub({
        routes: {
            ...base,
            "GET /Items/se1": { code: 200, body: { Id: "se1", Type: "Season", Name: "Season 1", SeriesId: "s1" } },
            "GET /Shows/s1/Episodes": page([episode], 1),
        },
    })
    jellyfin.getPlaylist(itemUrl("se1", "p"))
    assert.match(lastUrl(stub), /\/Shows\/s1\/Episodes\?.*seasonId=se1/)
})

test("a Jellyfin playlist uses /Playlists/{id}/Items", () => {
    const stub = installStub({
        routes: {
            ...base,
            "GET /Items/pl1": { code: 200, body: { Id: "pl1", Type: "Playlist", Name: "Mix" } },
            "GET /Playlists/pl1/Items": page([episode], 1),
        },
    })
    jellyfin.getPlaylist(itemUrl("pl1", "p"))
    assert.match(lastUrl(stub), /\/Playlists\/pl1\/Items\?/)
})

test("an album and a box set use /Items with parentId and the track order", () => {
    for (const Type of ["MusicAlbum", "BoxSet"]) {
        const stub = installStub({ routes: { ...base, "GET /Items/x1": { code: 200, body: { Id: "x1", Type, Name: "X" } }, "GET /Items": page([episode], 1) } })
        jellyfin.getPlaylist(itemUrl("x1", "p"))
        assert.match(lastUrl(stub), /parentId=x1/, Type)
        assert.match(lastUrl(stub), /sortBy=ParentIndexNumber%2CIndexNumber%2CSortName/, Type)
        resetState()
    }
})

test("getPlaylist on a video throws", () => {
    installStub({ routes: { ...base, "GET /Items/m1": { code: 200, body: { Id: "m1", Type: "Movie" } } } })
    assert.throws(
        () => jellyfin.getPlaylist(itemUrl("m1", "p")),
        (e: Error) => e instanceof ScriptException && e.message === "This Jellyfin item is not a playlist",
    )
})

test("an album playlist is in disc and track order", () => {
    const stub = installStub({ routes: { ...base, ["GET /Items/" + album.Id]: { code: 200, body: album }, "GET /Items": page([track], 1) } })
    jellyfin.getPlaylist(itemUrl(album.Id, "p"))
    assert.match(lastItemsUrl(stub), /sortBy=ParentIndexNumber%2CIndexNumber/)
})
