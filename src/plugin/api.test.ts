import assert from "node:assert/strict"
import { test } from "vitest"
import { api, baseUrl, NO_SERVER_MESSAGE, serverFromSourceUrl, userId } from "./api.ts"
import { installStub } from "../testing/stub.ts"

test("api throws LoginRequiredException when signed out", () => {
    const stub = installStub({ loggedIn: false })
    assert.throws(() => api("GET", "/Users/Me"), LoginRequiredException)
    assert.equal(stub.requests.length, 0)
})

test("api throws LoginRequiredException on 401", () => {
    installStub({ routes: { "GET /Users/Me": { code: 401, body: "" } } })
    assert.throws(() => api("GET", "/Users/Me"), LoginRequiredException)
})

test("api error has the path and the code but no query", () => {
    installStub({ routes: { "GET /Items": { code: 500, body: "" } } })
    assert.throws(
        () => api("GET", "/Items", { ApiKey: "secret" }),
        (e: Error) => e.message.includes("GET /Items (500)") && !e.message.includes("secret"),
    )
})

test("api builds the query and skips undefined", () => {
    const stub = installStub({ routes: { "GET /Items": { code: 200, body: { Items: [], TotalRecordCount: 0 } } } })
    api("GET", "/Items", { limit: 50, parentId: undefined, recursive: true })
    assert.equal(stub.requests[0]?.url, "https://jf.test/Items?limit=50&recursive=true")
    assert.equal(stub.requests[0]?.auth, true)
})

test("api sends a POST body as JSON", () => {
    const stub = installStub({ routes: { "POST /Sessions/Playing": { code: 204, body: "" } } })
    assert.equal(api("POST", "/Sessions/Playing", undefined, { ItemId: "a" }), undefined)
    assert.equal(stub.requests[0]?.method, "POST")
    assert.equal(stub.requests[0]?.body, '{"ItemId":"a"}')
    assert.equal(stub.requests[0]?.auth, true)
})

test("userId requests /Users/Me one time", () => {
    const stub = installStub({ routes: { "GET /Users/Me": { code: 200, body: { Id: "u1", Name: "n" } } } })
    assert.equal(userId(), "u1")
    assert.equal(userId(), "u1")
    assert.equal(stub.requests.length, 1)
})

test("api throws a ScriptException when a success reply is not JSON", () => {
    installStub({ routes: { "GET /Items": { code: 200, body: "<html>" } } })
    assert.throws(
        () => api("GET", "/Items", { ApiKey: "secret" }),
        (e: Error) => e instanceof ScriptException && e.message.includes("(not JSON)") && !e.message.includes("html") && !e.message.includes("secret"),
    )
})

const base = "https://plugin.test/JellyfinConfig.json"
test("serverFromSourceUrl reads the server value", () => {
    assert.equal(serverFromSourceUrl(base + "?server=https%3A%2F%2Fjf.example"), "https://jf.example")
    assert.equal(serverFromSourceUrl(base + "?server=https%3A%2F%2Fjf.example%2F%2F"), "https://jf.example")
    assert.equal(serverFromSourceUrl(base + "?server=https%3A%2F%2Fexample.org%2Fjellyfin"), "https://example.org/jellyfin")
    assert.equal(serverFromSourceUrl(base + "?server=https://jf.example:8920"), "https://jf.example:8920")
})
test("serverFromSourceUrl uses the first server value and ignores other values and a fragment", () => {
    assert.equal(serverFromSourceUrl(base + "?a=1&server=https%3A%2F%2Fone.example&server=https%3A%2F%2Ftwo.example#x"), "https://one.example")
})
test("serverFromSourceUrl ignores a fragment before the query", () => {
    assert.throws(
        () => serverFromSourceUrl(base + "#x?server=https%3A%2F%2Fjf.example"),
        (e: Error) => e.message === NO_SERVER_MESSAGE,
    )
    assert.equal(serverFromSourceUrl(base + "?server=https%3A%2F%2Fjf.example#y"), "https://jf.example")
})
test("serverFromSourceUrl rejects a missing or unsafe server without showing the address", () => {
    for (const bad of [
        undefined,
        base,
        base + "?server=",
        base + "?server=http%3A%2F%2Fjf.example",
        base + "?server=https%3A%2F%2F",
        base + "?server=https%3A%2F%2F%2F",
        base + "?server=https%3A%2F%2F%2F%2F",
        base + "?server=https%3A%2F%2F%2Fx",
        base + "?server=https:///x",
        base + "?server=%E0%A4%A",
    ]) {
        assert.throws(
            () => serverFromSourceUrl(bad),
            (e: Error) => e.message === NO_SERVER_MESSAGE,
        )
    }
})
test("baseUrl reads plugin.config.sourceUrl", () => {
    installStub()
    assert.equal(baseUrl(), "https://jf.test")
})
