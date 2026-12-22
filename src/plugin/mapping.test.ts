import assert from "node:assert/strict"
import { test } from "vitest"
import { authorOf, imageUrl, titleOf } from "./mapping.ts"
import { channel, fixture, jellyfin, playlist, track, video } from "../testing/helpers.ts"
import { installStub } from "../testing/stub.ts"
import type { BaseItem } from "../types.ts"

test("episode title has series, season, and episode number", () => {
    installStub()
    assert.equal(titleOf({ Id: "e", Type: "Episode", Name: "Pilot", SeriesName: "Show", ParentIndexNumber: 1, IndexNumber: 2 }), "Show - S01E02 - Pilot")
    assert.equal(titleOf({ Id: "e", Type: "Episode", Name: "Special", SeriesName: "Show" }), "Show - Special")
    assert.equal(titleOf({ Id: "m", Type: "Movie", Name: "Film" }), "Film")
})

test("a bare item still maps to a video", () => {
    installStub()
    const v = video({ Id: "x", Type: "Movie", Name: "Bare" })
    assert.equal(v.name, "Bare")
    assert.equal(v.duration, 0)
    assert.equal(v.datetime, 0)
    assert.deepEqual(v.thumbnails.sources, [])
    assert.equal(v.url, "https://jf.test/web/#/details?id=x&gj=v")
    assert.equal(v.shareUrl, v.url)
    assert.equal(v.isLive, false)
    assert.equal(v.author.name, "Jellyfin")
    assert.equal(v.author.url, "https://jf.test")
})

test("a track uses the album cover and the album artist", () => {
    installStub()
    const v = video(fixture("track.json"))
    assert.match(v.thumbnails.sources[0]?.url ?? "", /\/Images\/Primary\?tag=/)
    assert.match(v.author.url, /&gj=c$/)
})

test("a movie author is its library", () => {
    installStub()
    const library = { Id: "lib", Type: "CollectionFolder", Name: "Movies" }
    const v = video(fixture("movie.json"), library)
    assert.equal(v.author.name, "Movies")
    assert.equal(v.author.url, "https://jf.test/web/#/details?id=lib&gj=c")
    assert.equal(v.duration, Math.floor((fixture("movie.json").RunTimeTicks ?? 0) / 10000000))
})

test("an album maps to a playlist with a marker", () => {
    installStub()
    assert.match(playlist(fixture("album.json")).url, /&gj=p$/)
})

test("a video has two thumbnails", () => {
    installStub()
    const v = video(fixture("movie.json"))
    assert.deepEqual(
        v.thumbnails.sources.map((t) => t.quality),
        [320, 720],
    )
    assert.match(v.thumbnails.sources[0]?.url ?? "", /^https:\/\/jf\.test\/Items\/[0-9a-f]+\/Images\/Thumb\?tag=[0-9a-f]+&fillWidth=320&quality=90$/)
})

test("a video thumbnail is a wide picture, so that Grayjay does not stretch a poster", () => {
    installStub()
    const first = (item: BaseItem) => video(item).thumbnails.sources[0]?.url
    assert.equal(
        first({ Id: "e", Type: "Episode", PrimaryImageAspectRatio: 1.78, ImageTags: { Primary: "p" } }),
        "https://jf.test/Items/e/Images/Primary?tag=p&fillWidth=320&quality=90",
    )
    const poster = { Id: "m", Type: "Movie", PrimaryImageAspectRatio: 0.67, ImageTags: { Primary: "p" } }
    assert.equal(first({ ...poster, ImageTags: { Primary: "p", Thumb: "t" } }), "https://jf.test/Items/m/Images/Thumb?tag=t&fillWidth=320&quality=90")
    assert.equal(first({ ...poster, BackdropImageTags: ["b"] }), "https://jf.test/Items/m/Images/Backdrop/0?tag=b&fillWidth=320&quality=90")
    assert.equal(
        first({ ...poster, ParentThumbItemId: "s", ParentThumbImageTag: "pt" }),
        "https://jf.test/Items/s/Images/Thumb?tag=pt&fillWidth=320&quality=90",
    )
    assert.equal(
        first({ ...poster, ParentBackdropItemId: "s", ParentBackdropImageTags: ["pb"] }),
        "https://jf.test/Items/s/Images/Backdrop/0?tag=pb&fillWidth=320&quality=90",
    )
    assert.equal(first(poster), "https://jf.test/Items/m/Images/Primary?tag=p&fillWidth=320&quality=90")
})

test("a track without album artists uses AlbumArtist, then Unknown artist", () => {
    installStub()
    const withName = authorOf({ Id: "t", Type: "Audio", AlbumArtist: "Band" })
    assert.equal(withName.name, "Band")
    assert.equal(withName.url, "https://jf.test")
    const empty = authorOf({ Id: "t", Type: "Audio", AlbumArtists: [] })
    assert.equal(empty.name, "Unknown artist")
    assert.equal(empty.url, "https://jf.test")
    const album = authorOf({ Id: "a", Type: "MusicAlbum" })
    assert.equal(album.name, "Unknown artist")
    assert.equal(album.url, "https://jf.test")
})

test("an artist author links to the artist channel", () => {
    installStub()
    const author = authorOf({ Id: "t", Type: "Audio", AlbumArtists: [{ Name: "Band", Id: "ar1" }] })
    assert.equal(author.name, "Band")
    assert.equal(author.url, "https://jf.test/web/#/details?id=ar1&gj=c")
})

test("a track or album author has the artist picture, and none without an artist ID", () => {
    installStub()
    for (const type of ["Audio", "MusicAlbum"]) {
        const author = authorOf({ Id: "t", Type: type, AlbumArtists: [{ Name: "Band", Id: "ar1" }] })
        assert.equal(author.thumbnail, "https://jf.test/Items/ar1/Images/Primary?fillWidth=100&quality=90", type)
    }
    assert.equal(authorOf({ Id: "t", Type: "Audio", AlbumArtists: [{ Name: "Band" }] }).thumbnail, undefined)
})

test("toChannel uses the backdrop as banner and has none without one", () => {
    installStub()
    const withBackdrop = channel({ Id: "c1", Type: "MusicArtist", Name: "Band", Overview: "About", ImageTags: { Primary: "p1" }, BackdropImageTags: ["b1"] })
    assert.equal(withBackdrop.name, "Band")
    assert.equal(withBackdrop.description, "About")
    assert.equal(withBackdrop.url, "https://jf.test/web/#/details?id=c1&gj=c")
    assert.equal(withBackdrop.thumbnail, "https://jf.test/Items/c1/Images/Primary?tag=p1&fillWidth=400&quality=90")
    assert.equal(withBackdrop.banner, "https://jf.test/Items/c1/Images/Backdrop?tag=b1&fillWidth=1280&quality=90")
    const bare = channel({ Id: "c2", Type: "CollectionFolder", Name: "Movies" })
    assert.equal(bare.banner, undefined)
    assert.equal(bare.thumbnail, "")
    assert.equal(bare.description, "")
})

test("playlist videoCount uses RecursiveItemCount for a series and ChildCount for an album", () => {
    installStub()
    assert.equal(playlist({ Id: "s", Type: "Series", ChildCount: 2, RecursiveItemCount: 20 }).videoCount, 20)
    assert.equal(playlist({ Id: "s", Type: "Series", ChildCount: 2 }).videoCount, 2)
    assert.equal(playlist({ Id: "a", Type: "MusicAlbum", ChildCount: 9, RecursiveItemCount: 3 }).videoCount, 9)
    assert.equal(playlist({ Id: "a", Type: "MusicAlbum" }).videoCount, 0)
})

test("datetime uses PremiereDate, then DateCreated, then 0", () => {
    installStub()
    const both = video({ Id: "x", Type: "Movie", PremiereDate: "2020-01-02T00:00:00.0000000Z", DateCreated: "2021-01-01T00:00:00.0000000Z" })
    assert.equal(both.datetime, Date.UTC(2020, 0, 2) / 1000)
    const created = video({ Id: "x", Type: "Movie", DateCreated: "2021-01-01T00:00:00.0000000Z" })
    assert.equal(created.datetime, Date.UTC(2021, 0, 1) / 1000)
    assert.equal(video({ Id: "x", Type: "Movie", PremiereDate: "garbage" }).datetime, 0)
})

test("imageUrl falls back to the album tag and then the series tag", () => {
    installStub()
    assert.equal(
        imageUrl({ Id: "i", ImageTags: { Primary: "t1" }, AlbumId: "al", AlbumPrimaryImageTag: "t2" }, 320),
        "https://jf.test/Items/i/Images/Primary?tag=t1&fillWidth=320&quality=90",
    )
    assert.equal(
        imageUrl({ Id: "i", AlbumId: "al", AlbumPrimaryImageTag: "t2", SeriesId: "se", SeriesPrimaryImageTag: "t3" }, 320),
        "https://jf.test/Items/al/Images/Primary?tag=t2&fillWidth=320&quality=90",
    )
    assert.equal(
        imageUrl({ Id: "i", SeriesId: "se", SeriesPrimaryImageTag: "t3" }, 720),
        "https://jf.test/Items/se/Images/Primary?tag=t3&fillWidth=720&quality=90",
    )
    assert.equal(imageUrl({ Id: "i" }, 320), "")
})

test("an artist with a name but no ID links to the library", () => {
    installStub()
    const author = authorOf(
        { Id: "t", Type: "Audio", AlbumArtists: [{ Name: "Band" }], AlbumArtist: "Other" },
        { Id: "music", Name: "Music", CollectionType: "music" },
    )
    assert.equal(author.name, "Band")
    assert.equal(author.url, "https://jf.test/web/#/details?id=music&gj=c")
    assert.equal(jellyfin.isChannelUrl(author.url), true)
})

test("every fixture item maps without a throw", () => {
    installStub()
    for (const name of ["movie.json", "episode.json", "track.json"]) assert.ok(video(fixture(name)).name !== "", name)
    for (const name of ["series.json", "album.json"]) assert.ok(playlist(fixture(name)).name !== "", name)
    for (const name of ["artist.json"]) assert.ok(channel(fixture(name)).name !== "", name)
})

test("a track or album without a cover uses the album artist picture", () => {
    installStub()
    const bare: BaseItem = { ...track }
    delete bare.AlbumPrimaryImageTag
    const artistId = track.AlbumArtists?.[0]?.Id ?? ""
    assert.equal(imageUrl(bare, 320), "https://jf.test/Items/" + artistId + "/Images/Primary?fillWidth=320&quality=90")
    assert.equal(
        imageUrl({ Id: "a", Type: "MusicAlbum", AlbumArtists: [{ Id: "ar1", Name: "Band" }] }, 720),
        "https://jf.test/Items/ar1/Images/Primary?fillWidth=720&quality=90",
    )
    assert.equal(imageUrl({ Id: "m", Type: "Movie", AlbumArtists: [{ Id: "ar1" }] }, 320), "")
    assert.equal(imageUrl({ Id: "a", Type: "Audio", AlbumArtists: [{ Name: "Band" }] }, 320), "")
})
