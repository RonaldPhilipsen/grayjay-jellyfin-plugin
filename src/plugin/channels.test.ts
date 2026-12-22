import assert from "node:assert/strict"
import { test } from "vitest"
import { itemUrl } from "./links.ts"
import type { AnyPager } from "../testing/helpers.ts"
import { artist, base, episode, fixture, jellyfin, lastUrl, musicBase, page, series, track, urlsTo, view } from "../testing/helpers.ts"
import { installStub } from "../testing/stub.ts"

test("a shows library lists episodes, newest first", () => {
    const stub = installStub({ routes: { ...base, "GET /Items": page([episode], 120) } })
    const pager = jellyfin.getChannelContents(itemUrl("shows", "c"), null, null, null) as unknown as AnyPager
    assert.match(lastUrl(stub), /includeItemTypes=Episode/)
    assert.match(lastUrl(stub), /sortOrder=Descending/)
    assert.match(lastUrl(stub), /parentId=shows/)
    assert.match(lastUrl(stub), /limit=50/)
    assert.equal(pager.hasMore, true)
    pager.nextPage()
    assert.match(lastUrl(stub), /startIndex=1/)
})

test("searchChannelContents adds the search term", () => {
    const stub = installStub({ routes: { ...base, "GET /Items": page([episode], 1) } })
    jellyfin.searchChannelContents(itemUrl("shows", "c"), "pilot & more", null, null, null)
    assert.match(lastUrl(stub), /searchTerm=pilot%20%26%20more/)
})

test("a movies library channel maps videos with the library as author", () => {
    installStub({ routes: { ...base, "GET /Items": page([fixture("movie.json")], 1) } })
    const pager = jellyfin.getChannelContents(itemUrl("movies", "c"), null, null, null) as unknown as AnyPager
    assert.equal(view(pager.results[0]).author.name, "Movies")
})

test("getChannelPlaylists for a shows library asks for Series", () => {
    const stub = installStub({ routes: { ...base, "GET /Items": page([series], 1) } })
    const pager = jellyfin.getChannelPlaylists(itemUrl("shows", "c")) as unknown as AnyPager
    assert.match(lastUrl(stub), /includeItemTypes=Series/)
    assert.equal(pager.results.length, 1)
    assert.match(view(pager.results[0]).url, /&gj=p$/)
})

test("getChannel for a library uses the library item", () => {
    const stub = installStub({ routes: base })
    assert.equal(view(jellyfin.getChannel(itemUrl("shows", "c"))).name, "Shows")
    assert.ok(!stub.requests.some((r) => r.url.includes("/Items/")))
})

test("getChannel for another ID requests the item", () => {
    const stub = installStub({ routes: { ...base, "GET /Items/ar1": { code: 200, body: fixture("artist.json") } } })
    jellyfin.getChannel(itemUrl("ar1", "c"))
    assert.ok(stub.requests.some((r) => r.url.includes("/Items/ar1")))
})

test("an artist link is a channel with picture and text", () => {
    installStub({ routes: { ...base, ["GET /Items/" + artist.Id]: { code: 200, body: artist } } })
    const c = view(jellyfin.getChannel(itemUrl(artist.Id, "c")))
    assert.equal(c.name, artist.Name)
    assert.match(c.thumbnail, /\/Images\/Primary/)
    assert.equal(c.description, "Overview text.")
})

test("an artist channel lists tracks by artistIds and albums by albumArtistIds", () => {
    const stub = installStub({ routes: { ...base, ["GET /Items/" + artist.Id]: { code: 200, body: artist }, "GET /Items": page([track], 1) } })
    const tracks = jellyfin.getChannelContents(itemUrl(artist.Id, "c"), null, null, null) as unknown as AnyPager
    const trackQuery = new URL(urlsTo(stub, "/Items").at(-1) ?? "").searchParams
    assert.equal(trackQuery.get("artistIds"), artist.Id)
    assert.equal(trackQuery.get("includeItemTypes"), "Audio")
    assert.equal(trackQuery.get("recursive"), "true")
    assert.equal(trackQuery.get("sortBy"), "PremiereDate,Album,ParentIndexNumber,IndexNumber")
    assert.equal(trackQuery.get("sortOrder"), "Descending,Ascending,Ascending,Ascending")
    assert.equal(tracks.results.length, 1)
    const albums = jellyfin.getChannelPlaylists(itemUrl(artist.Id, "c")) as unknown as AnyPager
    const albumQuery = new URL(urlsTo(stub, "/Items").at(-1) ?? "").searchParams
    assert.equal(albumQuery.get("albumArtistIds"), artist.Id)
    assert.equal(albumQuery.get("includeItemTypes"), "MusicAlbum")
    assert.equal(albumQuery.get("recursive"), "true")
    assert.equal(albumQuery.get("sortBy"), "PremiereDate,SortName")
    assert.equal(albumQuery.get("sortOrder"), "Descending")
    assert.equal(albums.results.length, 1)
})

test("a library link wins over an artist and makes no item request", () => {
    const stub = installStub({ routes: { ...musicBase, "GET /Items": page([track], 1) } })
    jellyfin.getChannelContents(itemUrl("music", "c"), null, null, null)
    jellyfin.getChannelPlaylists(itemUrl("music", "c"))
    assert.ok(urlsTo(stub, "/Items").every((u) => /parentId=music/.test(u) && !/artistIds/i.test(u)))
    assert.ok(!stub.requests.some((r) => /\/Items\/[^?]/.test(r.url)))
})

test("an artist channel search adds the search term", () => {
    const stub = installStub({ routes: { ...base, "GET /Items": page([track], 1) } })
    jellyfin.searchChannelContents(itemUrl(artist.Id, "c"), "love", null, null, null)
    assert.match(urlsTo(stub, "/Items").at(-1) ?? "", /artistIds=.*searchTerm=love|searchTerm=love.*artistIds=/)
})
