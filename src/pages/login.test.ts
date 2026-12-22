// @vitest-environment happy-dom
import assert from "node:assert/strict"
import { afterEach, test, vi } from "vitest"
import {
    authHeader,
    deviceId,
    deviceName,
    finishLogin,
    initialServer,
    LoginError,
    loginMessage,
    passwordLogin,
    quickConnectLogin,
    startLoginPage,
} from "./login.ts"
import type { Deps, Device } from "./login.ts"

const server = "https://jf.test"
const doneUrl = "https://pages.test/login/done"
const device: Device = { name: "Grayjay Android", id: "abc" }

type Recorded = { url: string; method: string; authorization: string; body: string | undefined }
type Reply = { status?: number; body?: unknown } | (() => { status?: number; body?: unknown })

function setup(routes: Record<string, Reply>) {
    const requests: Recorded[] = []
    const navigated: string[] = []
    let clock = 0
    const deps: Deps = {
        fetch: async (input, init) => {
            const url = String(input)
            const method = init?.method ?? "GET"
            const headers = new Headers(init?.headers)
            requests.push({ url, method, authorization: headers.get("Authorization") ?? "", body: init?.body as string | undefined })
            const route = routes[`${method} ${url.slice(server.length)}`]
            if (!route) throw new TypeError("network error")
            const reply = typeof route === "function" ? route() : route
            return new Response(JSON.stringify(reply.body ?? null), { status: reply.status ?? 200 })
        },
        navigate: (url) => navigated.push(`${requests.length}:${url}`),
        sleep: async (ms) => {
            clock += ms
        },
        now: () => clock,
    }
    return { deps, requests, navigated }
}

afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
})

test("authHeader has the fixed form", () => {
    assert.equal(authHeader(device, "2"), 'MediaBrowser Client="Grayjay", Device="Grayjay Android", DeviceId="abc", Version="2"')
    assert.equal(authHeader(device, "2", "tok"), 'MediaBrowser Client="Grayjay", Device="Grayjay Android", DeviceId="abc", Version="2", Token="tok"')
})

test("deviceName reads the user agent", () => {
    assert.equal(deviceName("Mozilla/5.0 (Linux; Android 14)"), "Grayjay Android")
    assert.equal(deviceName("Mozilla/5.0 (X11; Linux x86_64)"), "Grayjay Desktop")
})

test("deviceId reads the saved value or makes and saves one", () => {
    const store = new Map<string, string>()
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) } as Storage
    assert.equal(
        deviceId(storage, () => "new"),
        "new",
    )
    assert.equal(store.get("jellyfin.deviceId"), "new")
    assert.equal(
        deviceId(storage, () => "other"),
        "new",
    )
})

test("passwordLogin sends AuthenticateByName without a token and returns the token", async () => {
    const { deps, requests } = setup({ "POST /Users/AuthenticateByName": { body: { AccessToken: "tok" } } })
    assert.equal(await passwordLogin(server, "ann", "secret", device, "2", deps), "tok")
    assert.equal(requests.length, 1)
    assert.deepEqual(JSON.parse(requests[0]?.body ?? ""), { Username: "ann", Pw: "secret" })
    assert.equal(requests[0]?.authorization, authHeader(device, "2"))
    assert.ok(!requests[0]?.authorization.includes("Token"))
})

test("passwordLogin gives wrong-password on 401 and unreachable on a network error", async () => {
    const wrong = setup({ "POST /Users/AuthenticateByName": { status: 401 } })
    await assert.rejects(
        passwordLogin(server, "ann", "bad", device, "2", wrong.deps),
        (e: LoginError) => e instanceof LoginError && e.kind === "wrong-password",
    )
    const down = setup({})
    await assert.rejects(passwordLogin(server, "ann", "bad", device, "2", down.deps), (e: LoginError) => e.kind === "unreachable")
    const broken = setup({ "POST /Users/AuthenticateByName": { status: 500 } })
    await assert.rejects(passwordLogin(server, "ann", "x", device, "2", broken.deps), (e: LoginError) => e.kind === "server" && e.message.includes("500"))
})

test("quickConnectLogin shows the code, polls, and exchanges the secret", async () => {
    let polls = 0
    const { deps, requests } = setup({
        "GET /QuickConnect/Enabled": { body: true },
        "POST /QuickConnect/Initiate": { body: { Secret: "s e", Code: "123456" } },
        "GET /QuickConnect/Connect?secret=s%20e": () => ({ body: { Authenticated: ++polls >= 2 } }),
        "POST /Users/AuthenticateWithQuickConnect": { body: { AccessToken: "tok" } },
    })
    const codes: string[] = []
    assert.equal(await quickConnectLogin(server, device, "2", deps, (c) => codes.push(c)), "tok")
    assert.deepEqual(codes, ["123456"])
    assert.equal(polls, 2)
    assert.deepEqual(JSON.parse(requests.at(-1)?.body ?? ""), { Secret: "s e" })
    assert.ok(requests.every((r) => r.authorization === authHeader(device, "2")))
})

test("quickConnectLogin gives quick-connect-off when Enabled is false", async () => {
    const { deps, requests } = setup({ "GET /QuickConnect/Enabled": { body: false } })
    await assert.rejects(
        quickConnectLogin(server, device, "2", deps, () => {}),
        (e: LoginError) => e.kind === "quick-connect-off",
    )
    assert.equal(requests.length, 1)
})

test("quickConnectLogin gives timeout after 300000 ms", async () => {
    let polls = 0
    const { deps } = setup({
        "GET /QuickConnect/Enabled": { body: true },
        "POST /QuickConnect/Initiate": { body: { Secret: "s", Code: "1" } },
        "GET /QuickConnect/Connect?secret=s": () => ({ body: { Authenticated: (polls++, false) } }),
    })
    await assert.rejects(
        quickConnectLogin(server, device, "2", deps, () => {}),
        (e: LoginError) => e.kind === "timeout",
    )
    // One poll every 3000 ms, and none at the limit itself.
    assert.equal(polls, 99)
})

test("finishLogin sends /Users/Me with the token before it navigates", async () => {
    const { deps, requests, navigated } = setup({ "GET /Users/Me": { body: {} } })
    await finishLogin(server, "tok", device, "2", doneUrl, deps)
    assert.equal(requests.at(-1)?.url, `${server}/Users/Me`)
    assert.equal(requests.at(-1)?.authorization, authHeader(device, "2", "tok"))
    assert.deepEqual(navigated, [`1:${doneUrl}`])
})

test("finishLogin does not navigate when /Users/Me fails", async () => {
    const { deps, navigated } = setup({ "GET /Users/Me": { status: 401 } })
    await assert.rejects(finishLogin(server, "tok", device, "2", doneUrl, deps), LoginError)
    assert.deepEqual(navigated, [])
})

test("no request goes to a host other than the server", async () => {
    const { deps, requests } = setup({
        "POST /Users/AuthenticateByName": { body: { AccessToken: "tok" } },
        "GET /QuickConnect/Enabled": { body: true },
        "POST /QuickConnect/Initiate": { body: { Secret: "s", Code: "1" } },
        "GET /QuickConnect/Connect?secret=s": { body: { Authenticated: true } },
        "POST /Users/AuthenticateWithQuickConnect": { body: { AccessToken: "tok" } },
        "GET /Users/Me": { body: {} },
    })
    await passwordLogin(server, "a", "b", device, "2", deps)
    await quickConnectLogin(server, device, "2", deps, () => {})
    await finishLogin(server, "tok", device, "2", doneUrl, deps)
    assert.ok(requests.length > 4)
    assert.ok(requests.every((r) => r.url.startsWith(`${server}/`)))
})

test("loginMessage tells a wrong password from an unreachable server", () => {
    assert.match(loginMessage("wrong-password", "https://pages.test"), /password/i)
    const unreachable = loginMessage("unreachable", "https://pages.test")
    assert.ok(unreachable.includes("https://pages.test"))
    assert.notEqual(unreachable, loginMessage("wrong-password", "https://pages.test"))
})

test("a second Quick Connect start cancels the first poll", async () => {
    vi.useFakeTimers()
    let initiated = 0
    const connects: string[] = []
    vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
        const url = String(input)
        const json = (body: unknown) => new Response(JSON.stringify(body))
        if (url.endsWith("/System/Info/Public")) return json({ ProductName: "Jellyfin Server" })
        if (url.endsWith("/QuickConnect/Enabled")) return json(true)
        if (url.endsWith("/QuickConnect/Initiate") && init?.method === "POST") return json({ Secret: `secret${++initiated}`, Code: String(initiated) })
        connects.push(url)
        return json({ Authenticated: false })
    })
    document.body.innerHTML = `
        <input id="server" />
        <button id="quick-connect" type="button"></button>
        <p id="code"></p>
        <form id="password-form"><input id="user" /><input id="password" type="password" /><button id="sign-in" type="submit"></button></form>
        <p id="message"></p>`
    localStorage.setItem("jellyfin.server", server)
    startLoginPage(document, doneUrl, "2")
    const button = document.getElementById("quick-connect") as HTMLButtonElement
    button.click()
    await vi.advanceTimersByTimeAsync(1000)
    button.click()
    await vi.advanceTimersByTimeAsync(3500)
    assert.equal(document.getElementById("message")?.textContent, "")
    assert.equal(initiated, 2)
    assert.deepEqual(connects, [`${server}/QuickConnect/Connect?secret=secret2`])
    assert.equal(document.getElementById("code")?.textContent?.includes("2"), true)
})

function pageHtml(): void {
    document.body.innerHTML = `
        <input id="server" />
        <button id="quick-connect" type="button"></button>
        <p id="code"></p>
        <form id="password-form"><input id="user" value="ann" /><input id="password" type="password" value="pw" /><button id="sign-in" type="submit"></button></form>
        <p id="message"></p>`
    localStorage.setItem("jellyfin.server", server)
}

function stubServer(hold: string) {
    const log: { path: string; token: boolean }[] = []
    let release: () => void = () => {}
    const held = new Promise<void>((resolve) => (release = resolve))
    vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
        const path = String(input).slice(server.length)
        const authorization = new Headers(init?.headers).get("Authorization") ?? ""
        if (path !== "/System/Info/Public") log.push({ path, token: authorization.includes("Token=") })
        if (path === hold) await held
        const json = (body: unknown) => new Response(JSON.stringify(body))
        if (path === "/System/Info/Public") return json({ ProductName: "Jellyfin Server" })
        if (path === "/Users/AuthenticateByName") return json({ AccessToken: "tok" })
        if (path === "/QuickConnect/Enabled") return json(true)
        if (path === "/QuickConnect/Initiate") return json({ Secret: "s", Code: "1" })
        return json({ Authenticated: false })
    })
    return { log, release }
}

test("a cancelled password sign-in does not send /Users/Me", async () => {
    vi.useFakeTimers()
    const { log, release } = stubServer("/Users/AuthenticateByName")
    pageHtml()
    startLoginPage(document, doneUrl, "2")
    document.getElementById("sign-in")?.click()
    await vi.advanceTimersByTimeAsync(10)
    ;(document.getElementById("quick-connect") as HTMLButtonElement).click()
    await vi.advanceTimersByTimeAsync(10)
    release()
    await vi.advanceTimersByTimeAsync(4000)
    assert.ok(!log.some((r) => r.path === "/Users/Me"))
})

test("after /Users/Me no request without the token follows", async () => {
    vi.useFakeTimers()
    const { log, release } = stubServer("/Users/Me")
    pageHtml()
    startLoginPage(document, doneUrl, "2")
    document.getElementById("sign-in")?.click()
    await vi.advanceTimersByTimeAsync(10)
    assert.equal(log.at(-1)?.path, "/Users/Me")
    ;(document.getElementById("quick-connect") as HTMLButtonElement).click()
    await vi.advanceTimersByTimeAsync(4000)
    release()
    await vi.advanceTimersByTimeAsync(10)
    const after = log.slice(log.findIndex((r) => r.path === "/Users/Me") + 1)
    assert.deepEqual(after, [])
})

test("after a failed /Users/Me the user can sign in again", async () => {
    vi.useFakeTimers()
    let me = 0
    const paths: string[] = []
    vi.stubGlobal("fetch", async (input: string) => {
        const path = String(input).slice(server.length)
        paths.push(path)
        const json = (body: unknown) => new Response(JSON.stringify(body))
        if (path === "/System/Info/Public") return json({ ProductName: "Jellyfin Server" })
        if (path === "/Users/AuthenticateByName") return json({ AccessToken: "tok" })
        if (path === "/Users/Me") return ++me === 1 ? new Response("", { status: 500 }) : json({})
        return json({ Authenticated: false })
    })
    pageHtml()
    startLoginPage(document, doneUrl, "2")
    const signIn = document.getElementById("sign-in") as HTMLButtonElement
    signIn.click()
    await vi.advanceTimersByTimeAsync(50)
    assert.match(document.getElementById("message")?.textContent ?? "", /Try again/)
    assert.equal(signIn.disabled, false)
    assert.equal((document.getElementById("quick-connect") as HTMLButtonElement).disabled, false)
    signIn.click()
    await vi.advanceTimersByTimeAsync(50)
    assert.equal(paths.filter((p) => p === "/Users/AuthenticateByName").length, 2)
    assert.equal(me, 2)
    assert.equal(document.getElementById("message")?.textContent, "")
})

test("a failed request keeps its HTTP status, and only 401 means a wrong password", async () => {
    const wrong = setup({ "POST /Users/AuthenticateByName": { status: 401 } })
    await assert.rejects(passwordLogin(server, "ann", "bad", device, "2", wrong.deps), (e: LoginError) => e.kind === "wrong-password" && e.status === 401)
    const forbidden = setup({ "POST /Users/AuthenticateByName": { status: 403 } })
    await assert.rejects(passwordLogin(server, "ann", "bad", device, "2", forbidden.deps), (e: LoginError) => e.kind === "server" && e.status === 403)
})

test("quickConnectLogin sends no poll at or after the time limit", async () => {
    const pollTimes: number[] = []
    const { deps } = setup({
        "GET /QuickConnect/Enabled": { body: true },
        "POST /QuickConnect/Initiate": { body: { Secret: "s", Code: "1" } },
        "GET /QuickConnect/Connect?secret=s": () => (pollTimes.push(deps.now()), { body: { Authenticated: false } }),
    })
    await assert.rejects(
        quickConnectLogin(server, device, "2", deps, () => {}),
        (e: LoginError) => e.kind === "timeout",
    )
    assert.ok(pollTimes.length > 0)
    assert.ok(
        pollTimes.every((t) => t < 300000),
        `last poll at ${pollTimes.at(-1)}`,
    )
})

test("an error clears the old Quick Connect code", async () => {
    vi.useFakeTimers()
    vi.stubGlobal("fetch", async (input: string) => {
        const path = String(input).slice(server.length)
        const json = (body: unknown) => new Response(JSON.stringify(body))
        if (path === "/System/Info/Public") return json({ ProductName: "Jellyfin Server" })
        if (path === "/QuickConnect/Enabled") return json(true)
        if (path === "/QuickConnect/Initiate") return json({ Secret: "s", Code: "654321" })
        return new Response("", { status: 500 })
    })
    pageHtml()
    startLoginPage(document, doneUrl, "2")
    ;(document.getElementById("quick-connect") as HTMLButtonElement).click()
    await vi.advanceTimersByTimeAsync(10)
    assert.match(document.getElementById("code")?.textContent ?? "", /654321/)
    await vi.advanceTimersByTimeAsync(3500)
    assert.equal(document.getElementById("code")?.textContent, "")
    assert.match(document.getElementById("message")?.textContent ?? "", /unexpected answer/)
})

test("a password login stops the Quick Connect poll", async () => {
    vi.useFakeTimers()
    const { log } = stubServer("")
    pageHtml()
    startLoginPage(document, doneUrl, "2")
    ;(document.getElementById("quick-connect") as HTMLButtonElement).click()
    await vi.advanceTimersByTimeAsync(3500)
    assert.ok(log.some((r) => r.path.startsWith("/QuickConnect/Connect")))
    document.getElementById("sign-in")?.click()
    await vi.advanceTimersByTimeAsync(10000)
    const me = log.findIndex((r) => r.path === "/Users/Me")
    assert.ok(me >= 0)
    const signInAt = log.findIndex((r) => r.path === "/Users/AuthenticateByName")
    assert.ok(!log.slice(signInAt).some((r) => r.path.startsWith("/QuickConnect/")))
})

test("the server is not saved after a failed check", async () => {
    vi.stubGlobal("fetch", async () => new Response("missing", { status: 404 }))
    pageHtml()
    localStorage.removeItem("jellyfin.server")
    ;(document.getElementById("server") as HTMLInputElement).value = "jf.example"
    startLoginPage(document, doneUrl, "2")
    ;(document.getElementById("server") as HTMLInputElement).value = "jf.example"
    document.getElementById("sign-in")?.click()
    await vi.waitFor(() => assert.match(document.getElementById("message")?.textContent ?? "", /HTTP 404/))
    assert.equal(localStorage.getItem("jellyfin.server"), null)
})

test("initialServer prefers a valid server argument over the saved address", () => {
    assert.equal(initialServer("?server=https%3A%2F%2Fjf.example%3A8920%2Fjf", "https://old.example"), "https://jf.example:8920/jf")
    assert.equal(initialServer("?server=https://jf.example/web/", null), "https://jf.example")
})

test("initialServer keeps the saved address when the argument is missing, unfilled or not https", () => {
    assert.equal(initialServer("", "https://old.example"), "https://old.example")
    assert.equal(initialServer("?server=__SERVER_URL__", "https://old.example"), "https://old.example")
    assert.equal(initialServer("?server=http%3A%2F%2Fjf.example", "https://old.example"), "https://old.example")
    assert.equal(initialServer("?server=", null), "")
    assert.equal(initialServer("", null), "")
})

/** Sets the address of the test page. happy-dom offers this, but its type is not in the DOM types. */
function setPageUrl(url: string): void {
    ;(window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(url)
}

test("the login page fills the server field from the server argument", () => {
    pageHtml()
    localStorage.setItem("jellyfin.server", "https://old.example")
    setPageUrl("https://pages.test/login?server=https%3A%2F%2Fjf.example")
    try {
        startLoginPage(document, doneUrl, "2")
        assert.equal((document.getElementById("server") as HTMLInputElement).value, "https://jf.example")
    } finally {
        setPageUrl("about:blank")
    }
})
