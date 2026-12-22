import assert from "node:assert/strict"
import { test } from "vitest"
import { itemUrl } from "./links.ts"
import { PAGE_SIZE } from "./constants.ts"
import type { AnyPager } from "../testing/helpers.ts"
import { base, episode, jellyfin, lastItemsUrl, lastUrl, movieItem, page } from "../testing/helpers.ts"
import { installStub } from "../testing/stub.ts"

test("the pager asks for the next start index", () => {
    const stub = installStub({
        routes: {
            ...base,
            "GET /Items": page(
                Array.from({ length: PAGE_SIZE }, () => episode),
                120,
            ),
        },
    })
    const pager = jellyfin.getChannelContents(itemUrl("shows", "c"), null, null, null) as unknown as AnyPager
    pager.nextPage()
    assert.match(lastUrl(stub), /startIndex=50/)
    assert.equal(pager.results.length, PAGE_SIZE)
})

test("the last page has no more pages", () => {
    installStub({ routes: { ...base, "GET /Items": page([episode], 1) } })
    assert.equal(jellyfin.getChannelContents(itemUrl("shows", "c"), null, null, null).hasMore, false)
})

test("nextPage with no more pages leaves results empty and returns the pager", () => {
    const stub = installStub({ routes: { ...base, "GET /Items": page([episode], 1) } })
    const pager = jellyfin.getChannelContents(itemUrl("shows", "c"), null, null, null) as unknown as AnyPager
    const count = stub.requests.length
    assert.equal(pager.nextPage(), pager)
    assert.deepEqual(pager.results, [])
    assert.equal(stub.requests.length, count)
})

test("an empty page stops the paging", () => {
    const stub = installStub({ routes: { ...base, "GET /Items": page([episode], 5) } })
    const pager = jellyfin.getChannelContents(itemUrl("shows", "c"), null, null, null) as unknown as AnyPager
    stub.requests.length = 0
    installStub({ routes: { ...base, "GET /Items": page([], 5) } })
    pager.nextPage()
    assert.equal(pager.results.length, 0)
    assert.equal(pager.hasMore, false)
})

test("a search pager loads the next page", () => {
    const stub = installStub({
        routes: {
            ...base,
            "GET /Items": page(
                Array.from({ length: PAGE_SIZE }, () => movieItem),
                120,
            ),
        },
    })
    const pager = jellyfin.search("alien", null, null, null) as unknown as AnyPager
    assert.equal(pager.hasMore, true)
    pager.nextPage()
    assert.match(lastItemsUrl(stub), /startIndex=50/)
})
