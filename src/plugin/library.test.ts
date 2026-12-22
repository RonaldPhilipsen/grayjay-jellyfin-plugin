import assert from "node:assert/strict"
import { test } from "vitest"
import { libraries, libraryOf, listQuery } from "./library.ts"
import { FIELDS } from "./constants.ts"
import { resetState } from "./state.ts"
import { base, me, movies, music, page, shows } from "../testing/helpers.ts"
import { installStub } from "../testing/stub.ts"

test("listQuery has the shared values and reads the user ID when called", () => {
    const stub = installStub({ routes: { "GET /Users/Me": { code: 200, body: { Id: "u1", Name: "n" } } } })
    assert.equal(FIELDS, "PrimaryImageAspectRatio,Overview,DateCreated,ChildCount,ParentId,RecursiveItemCount")
    assert.equal(stub.requests.length, 0)
    assert.deepEqual(listQuery(), { userId: "u1", fields: FIELDS, imageTypeLimit: 1, enableImageTypes: "Primary,Backdrop,Thumb" })
    assert.equal(stub.requests.length, 1)
})

test("libraries keeps only movies, shows, and music", () => {
    installStub({
        routes: {
            "GET /Users/Me": me,
            "GET /UserViews": {
                code: 200,
                body: {
                    Items: [
                        { Id: "1", Name: "Movies", CollectionType: "movies" },
                        { Id: "2", Name: "Books", CollectionType: "books" },
                        { Id: "3", Name: "Music", CollectionType: "music" },
                    ],
                    TotalRecordCount: 3,
                },
            },
        },
    })
    assert.deepEqual(
        libraries().map((l) => l.Name),
        ["Movies", "Music"],
    )
})

test("libraries asks the server one time and resetState clears it", () => {
    const stub = installStub({ routes: base })
    libraries()
    libraries()
    assert.equal(stub.requests.filter((r) => r.url.includes("/UserViews")).length, 1)
    resetState()
    libraries()
    assert.equal(stub.requests.filter((r) => r.url.includes("/UserViews")).length, 2)
})

test("libraryOf uses ParentId first, then the item type", () => {
    installStub({ routes: { ...base, "GET /UserViews": page([movies, shows, music], 3) } })
    assert.equal(libraryOf({ Id: "a", Type: "Movie", ParentId: "shows" })?.Id, "shows")
    assert.equal(libraryOf({ Id: "a", Type: "Movie" })?.Id, "movies")
    assert.equal(libraryOf({ Id: "a", Type: "BoxSet" })?.Id, "movies")
    for (const Type of ["Episode", "Series", "Season"]) assert.equal(libraryOf({ Id: "a", Type })?.Id, "shows", Type)
    for (const Type of ["Audio", "MusicAlbum", "MusicArtist"]) assert.equal(libraryOf({ Id: "a", Type })?.Id, "music", Type)
    assert.equal(libraryOf({ Id: "a", Type: "Playlist" }), undefined)
    assert.equal(libraryOf({ Id: "a" }), undefined)
})

test("libraryOf returns undefined when the library is missing", () => {
    installStub({ routes: base })
    assert.equal(libraryOf({ Id: "a", Type: "Audio" }), undefined)
})
