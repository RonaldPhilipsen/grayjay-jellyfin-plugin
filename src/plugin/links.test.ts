import assert from "node:assert/strict"
import { test } from "vitest"
import { itemUrl, kindOf, parseItemUrl } from "./links.ts"
import { jellyfin } from "../testing/helpers.ts"
import { installStub } from "../testing/stub.ts"
import { resetState } from "./state.ts"

test("itemUrl and parseItemUrl agree", () => {
    installStub()
    assert.equal(itemUrl("abc", "p"), "https://jf.test/web/#/details?id=abc&gj=p")
    assert.deepEqual(parseItemUrl("https://jf.test/web/#/details?id=abc&gj=p"), { id: "abc", kind: "p" })
    assert.deepEqual(parseItemUrl("https://jf.test/web/#/details?id=abc&serverId=1"), { id: "abc", kind: null })
    assert.deepEqual(parseItemUrl("https://jf.test/web/#/details?context=home&gj=c&serverId=1&id=abc"), { id: "abc", kind: "c" })
    assert.equal(parseItemUrl("https://other.test/web/#/details?id=abc"), null)
    assert.equal(parseItemUrl("https://jf.test/web/#/home"), null)
    assert.equal(parseItemUrl("https://jf.test/web/#/details?serverId=1"), null)
    assert.equal(parseItemUrl("not a url"), null)
})

test("a copied link to a series is a playlist link", () => {
    const stub = installStub({ routes: { "GET /Items/s1": { code: 200, body: { Id: "s1", Type: "Series" } } } })
    const url = "https://jf.test/web/#/details?id=s1&serverId=1"
    assert.equal(jellyfin.isPlaylistUrl(url), true)
    assert.equal(jellyfin.isContentDetailsUrl(url), false)
    assert.equal(jellyfin.isChannelUrl(url), false)
    assert.equal(stub.requests.filter((r) => r.url.includes("/Items/s1")).length, 1)
})

test("a link with the gj marker needs no request", () => {
    const stub = installStub()
    assert.equal(jellyfin.isChannelUrl("https://jf.test/web/#/details?id=a&gj=c"), true)
    assert.equal(jellyfin.isContentDetailsUrl("https://jf.test/web/#/details?id=a&gj=c"), false)
    assert.equal(jellyfin.isContentDetailsUrl("https://other.test/x"), false)
    assert.equal(stub.requests.length, 0)
})

test("an unmarked link does not throw when the request fails", () => {
    installStub({ loggedIn: false })
    const url = "https://jf.test/web/#/details?id=x1&serverId=1"
    assert.equal(jellyfin.isContentDetailsUrl(url), true)
    assert.equal(jellyfin.isPlaylistUrl(url), false)
    assert.equal(jellyfin.isChannelUrl(url), false)
})

test("kindOf maps each type group", () => {
    for (const Type of ["Movie", "Episode", "MusicVideo", "Audio"]) assert.equal(kindOf({ Id: "a", Type }), "v", Type)
    for (const Type of ["Series", "Season", "MusicAlbum", "Playlist", "BoxSet"]) assert.equal(kindOf({ Id: "a", Type }), "p", Type)
    for (const Type of ["CollectionFolder", "UserView", "MusicArtist"]) assert.equal(kindOf({ Id: "a", Type }), "c", Type)
    assert.equal(kindOf({ Id: "a", Type: "Photo" }), null)
    assert.equal(kindOf({ Id: "a" }), null)
})

test("kindOf ignores names from Object.prototype", () => {
    assert.equal(kindOf({ Id: "a", Type: "constructor" }), null)
    assert.equal(kindOf({ Id: "a", Type: "toString" }), null)
})

test("parseItemUrl checks the prefix and decodes with care", () => {
    installStub()
    assert.deepEqual(parseItemUrl("https://jf.test/web/#!/details?id=abc"), { id: "abc", kind: null })
    assert.equal(parseItemUrl("https://jf.test.evil.example/web/#/details?id=abc"), null)
    assert.equal(parseItemUrl("https://jf.test/web/#/details?id=%E0%A4%A"), null)
    assert.deepEqual(parseItemUrl("https://jf.test/web/#/details?id=a%20b&gj=v"), { id: "a b", kind: "v" })
})

test("a failed kind lookup is not cached", () => {
    installStub({ routes: { "GET /Items/k1": { code: 500, body: "" } } })
    const url = "https://jf.test/web/#/details?id=k1"
    assert.equal(jellyfin.isPlaylistUrl(url), false)
    installStub({ routes: { "GET /Items/k1": { code: 200, body: { Id: "k1", Type: "MusicAlbum" } } } })
    assert.equal(jellyfin.isPlaylistUrl(url), true)
})

test("a base URL with a trailing slash gives no double slash", () => {
    installStub()
    const config = plugin.config as unknown as { sourceUrl: string }
    const original = config.sourceUrl
    config.sourceUrl = "https://plugin.test/JellyfinConfig.json?server=https%3A%2F%2Fjf.test%2F"
    resetState()
    try {
        assert.equal(itemUrl("abc", "v"), "https://jf.test/web/#/details?id=abc&gj=v")
    } finally {
        config.sourceUrl = original
        resetState()
    }
})
