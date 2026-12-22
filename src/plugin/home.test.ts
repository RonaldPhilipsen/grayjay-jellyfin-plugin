import assert from "node:assert/strict"
import { test } from "vitest"
import { firstTrackPerAlbum, mergeHome } from "./home.ts"
import type { AnyPager } from "../testing/helpers.ts"
import { homeRoutes, jellyfin, music, page, view } from "../testing/helpers.ts"
import { installStub } from "../testing/stub.ts"

test("mergeHome keeps the order and shows each item one time", () => {
    const a = { Id: "a", Type: "Movie", Name: "A" },
        b = { Id: "b", Type: "Movie", Name: "B" }
    assert.deepEqual(
        mergeHome([[a], [b, a], []]).map((i) => i.Id),
        ["a", "b"],
    )
})

test("mergeHome leaves out a book", () => {
    assert.deepEqual(
        mergeHome([
            [
                { Id: "k", Type: "Book", Name: "K" },
                { Id: "m", Type: "Movie", Name: "M" },
            ],
        ]).map((i) => i.Id),
        ["m"],
    )
})

test("firstTrackPerAlbum keeps one track for each album", () => {
    const t = (Id: string, AlbumId: string) => ({ Id, AlbumId, Type: "Audio", Name: Id })
    assert.deepEqual(
        firstTrackPerAlbum([t("1", "x"), t("2", "x"), t("3", "y")], 16).map((i) => i.Id),
        ["1", "3"],
    )
    assert.equal(firstTrackPerAlbum([t("1", "x"), t("3", "y")], 1).length, 1)
})

test("getHome asks for resume, next up, and latest, in that order", () => {
    const stub = installStub({ routes: homeRoutes })
    const pager = jellyfin.getHome() as unknown as AnyPager
    const paths = stub.requests.map((r) => new URL(r.url).pathname).filter((p) => p !== "/Users/Me" && p !== "/UserViews")
    assert.deepEqual(paths, ["/UserItems/Resume", "/UserItems/Resume", "/Shows/NextUp", "/Items/Latest", "/Items/Latest"])
    assert.equal(pager.hasMore, false)
    assert.deepEqual(
        pager.results.map((r) => (r as { name: string }).name),
        ["M1", "Show 2 - S01E01 - Episode 1", "L1"],
    )
})

test("getHome uses the section requests of the brief", () => {
    const stub = installStub({
        routes: {
            ...homeRoutes,
            "GET /UserViews": { code: 200, body: { Items: [music], TotalRecordCount: 1 } },
            "GET /Items": page(
                [
                    { Id: "t1", AlbumId: "x", Type: "Audio", Name: "T1" },
                    { Id: "t2", AlbumId: "x", Type: "Audio", Name: "T2" },
                ],
                2,
            ),
        },
    })
    const pager = jellyfin.getHome() as unknown as AnyPager
    const q = (n: number) => new URL(stub.requests.filter((r) => !/Users\/Me|UserViews/.test(r.url))[n]?.url ?? "").searchParams
    assert.equal(q(0).get("mediaTypes"), "Video")
    assert.equal(q(0).get("limit"), "24")
    assert.equal(q(1).get("mediaTypes"), "Audio")
    assert.equal(q(3).get("includeItemTypes"), "Audio")
    assert.equal(q(3).get("limit"), "200")
    assert.equal(q(3).get("sortOrder"), "Descending,Ascending,Ascending")
    assert.deepEqual(
        pager.results.map((r) => (r as { name: string }).name),
        ["M1", "Show 2 - S01E01 - Episode 1", "T1"],
    )
})

test("a failed section does not empty the home feed", () => {
    installStub({ routes: { ...homeRoutes, "GET /Shows/NextUp": { code: 500, body: "" } } })
    assert.ok((jellyfin.getHome() as unknown as AnyPager).results.length > 0)
})

test("a signed-out home feed asks for login", () => {
    installStub({ loggedIn: false })
    assert.throws(() => jellyfin.getHome(), LoginRequiredException)
})

test("a failed library lookup leaves the other home sections", () => {
    installStub({ routes: { ...homeRoutes, "GET /UserViews": { code: 500, body: "" } } })
    const pager = jellyfin.getHome() as unknown as AnyPager
    assert.deepEqual(
        pager.results.map((r) => view(r).name),
        ["M1", "Show 2 - S01E01 - Episode 1"],
    )
    installStub({ routes: { ...homeRoutes, "GET /UserViews": { code: 401, body: "" } } })
    assert.throws(() => jellyfin.getHome(), LoginRequiredException)
})
