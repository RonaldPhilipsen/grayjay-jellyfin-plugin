import assert from "node:assert/strict"
import { test } from "vitest"
import { userId } from "./plugin/api.ts"
import { itemUrl } from "./plugin/links.ts"
import { resetState } from "./plugin/state.ts"
import type { AnyPager } from "./testing/helpers.ts"
import { artist, base, jellyfin, lastItemsUrl, lastUrl, movieItem, musicBase, page, series, urlsTo } from "./testing/helpers.ts"
import { installStub } from "./testing/stub.ts"

test("the script sets source.enable", () => {
    installStub()
    assert.equal(typeof source.enable, "function")
})

test("saveState and enable keep the user ID", () => {
    installStub({ routes: { "GET /Users/Me": { code: 200, body: { Id: "u1", Name: "n" } } } })
    userId()
    const saved = jellyfin.saveState()
    assert.equal(saved, JSON.stringify({ userId: "u1" }))
    resetState()
    const stub = installStub()
    jellyfin.enable({} as SourceConfig, {}, saved)
    assert.equal(userId(), "u1")
    assert.equal(stub.requests.length, 0)
})

test("enable does not throw on a bad saved state", () => {
    installStub()
    for (const saved of ["not json", "null", "[1]", '{"userId":5}', null]) {
        assert.doesNotThrow(() => jellyfin.enable({} as SourceConfig, {}, saved))
    }
})

test("getChannelCapabilities lists videos and chronological order", () => {
    installStub()
    const caps = jellyfin.getChannelCapabilities() as unknown as { types: unknown[]; sorts: unknown[]; filters: unknown[] }
    assert.deepEqual(caps.types, [Type.Feed.Videos])
    assert.deepEqual(caps.sorts, [Type.Order.Chronological])
    assert.deepEqual(caps.filters, [])
})

test("getUserSubscriptions returns one link for each library", () => {
    installStub({ routes: { ...base, "GET /Artists": page([], 0) } })
    assert.deepEqual(jellyfin.getUserSubscriptions(), [itemUrl("movies", "c"), itemUrl("shows", "c")])
})

test("getUserPlaylists returns playlist links", () => {
    const stub = installStub({
        routes: {
            ...base,
            "GET /Items": page(
                [
                    { Id: "pl1", Type: "Playlist" },
                    { Id: "pl2", Type: "Playlist" },
                ],
                2,
            ),
        },
    })
    assert.deepEqual(jellyfin.getUserPlaylists(), [itemUrl("pl1", "p"), itemUrl("pl2", "p")])
    assert.match(lastUrl(stub), /includeItemTypes=Playlist/)
})

test("search asks for videos and tracks", () => {
    const stub = installStub({ routes: { ...base, "GET /Items": page([movieItem], 1) } })
    const pager = jellyfin.search("alien", null, null, null) as unknown as AnyPager
    const url = lastItemsUrl(stub)
    assert.match(url, /searchTerm=alien/)
    assert.match(url, /includeItemTypes=Movie%2CEpisode%2CMusicVideo%2CAudio/)
    assert.match(url, /recursive=true/)
    assert.equal(pager.results.length, 1)
})

test("searchPlaylists asks for shows, albums, playlists, and collections", () => {
    const stub = installStub({ routes: { ...base, "GET /Items": page([series], 1) } })
    const pager = jellyfin.searchPlaylists("alien") as unknown as AnyPager
    assert.match(lastItemsUrl(stub), /includeItemTypes=Series%2CMusicAlbum%2CPlaylist%2CBoxSet/)
    assert.equal(pager.results.length, 1)
})

test("an empty search sends no request", () => {
    const stub = installStub({ routes: base })
    assert.equal((jellyfin.search("  ", null, null, null) as unknown as AnyPager).results.length, 0)
    assert.equal((jellyfin.searchPlaylists("") as unknown as AnyPager).results.length, 0)
    assert.equal((jellyfin.searchChannels(" ") as unknown as AnyPager).results.length, 0)
    assert.deepEqual(jellyfin.searchSuggestions(""), [])
    assert.deepEqual(jellyfin.searchSuggestions("   "), [])
    assert.equal(stub.requests.length, 0)
})

test("searchChannels finds a library by a part of its name", () => {
    installStub({ routes: { ...base, "GET /Artists": page([], 0) } })
    const pager = jellyfin.searchChannels("mov") as unknown as { results: { name: string }[]; hasMore: boolean }
    assert.deepEqual(
        pager.results.map((c) => c.name),
        ["Movies"],
    )
    assert.equal(pager.hasMore, false)
    assert.deepEqual(
        (jellyfin.searchChannels("MOV") as unknown as typeof pager).results.map((c) => c.name),
        ["Movies"],
    )
})

test("suggestions have each name one time", () => {
    const stub = installStub({
        routes: { ...base, "GET /Search/Hints": { code: 200, body: { SearchHints: [{ Name: "Alien" }, { Name: "Alien" }, { Name: "Aliens" }] } } },
    })
    assert.deepEqual(jellyfin.searchSuggestions("ali"), ["Alien", "Aliens"])
    assert.match(lastUrl(stub), /limit=10/)
    assert.match(lastUrl(stub), /userId=u1/)
})

test("a search term with special characters is encoded", () => {
    const stub = installStub({ routes: { ...base, "GET /Items": page([], 0) } })
    jellyfin.search("AC/DC & friends", null, null, null)
    assert.match(lastItemsUrl(stub), /searchTerm=AC%2FDC%20%26%20friends/)
})

test("the search capabilities list the mixed feed", () => {
    installStub({ routes: base })
    const caps = jellyfin.getSearchCapabilities() as unknown as { types: unknown[] }
    assert.deepEqual(caps.types, [Type.Feed.Mixed])
})

test("searchChannels lists libraries first and then artists", () => {
    const stub = installStub({ routes: { ...musicBase, "GET /Artists": page([{ ...artist, Name: "Musicology" }], 1) } })
    const result = jellyfin.searchChannels("music") as unknown as { results: { name: string }[] }
    assert.deepEqual(
        result.results.map((c) => c.name),
        ["Music", "Musicology"],
    )
    const q = new URL(urlsTo(stub, "/Artists")[0] ?? "").searchParams
    assert.equal(q.get("searchTerm"), "music")
    assert.equal(q.get("limit"), "50")
    assert.equal(q.get("userId"), "u1")
})

test("favorite artists are subscriptions after the libraries", () => {
    const stub = installStub({ routes: { ...musicBase, "GET /Artists": page([artist], 1) } })
    assert.deepEqual(jellyfin.getUserSubscriptions(), [itemUrl("music", "c"), itemUrl(artist.Id, "c")])
    const q = new URL(urlsTo(stub, "/Artists")[0] ?? "").searchParams
    assert.equal(q.get("isFavorite"), "true")
    assert.equal(q.get("userId"), "u1")
})

test("a failed artist lookup still returns the libraries", () => {
    installStub({ routes: { ...base, "GET /Artists": { code: 500, body: "" } } })
    assert.deepEqual(
        (jellyfin.searchChannels("mov") as unknown as { results: { name: string }[] }).results.map((c) => c.name),
        ["Movies"],
    )
    assert.deepEqual(jellyfin.getUserSubscriptions(), [itemUrl("movies", "c"), itemUrl("shows", "c")])
    installStub({ routes: { ...base, "GET /Artists": { code: 401, body: "" } } })
    assert.throws(() => jellyfin.getUserSubscriptions(), LoginRequiredException)
    assert.throws(() => jellyfin.searchChannels("mov"), LoginRequiredException)
})
