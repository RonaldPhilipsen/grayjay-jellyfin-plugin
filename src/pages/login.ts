import { checkServer, normalizeServer, notJellyfinMessage } from "./server.ts"

export type Device = { name: "Grayjay Android" | "Grayjay Desktop"; id: string }

export type Deps = {
    fetch: typeof fetch
    navigate: (url: string) => void
    sleep: (ms: number) => Promise<void>
    now: () => number
}

type LoginErrorKind = "wrong-password" | "quick-connect-off" | "unreachable" | "timeout" | "server"

const POLL_INTERVAL_MS = 3000
const POLL_LIMIT_MS = 300000

/** A login failure. The message holds a step name and an HTTP status at most, never a secret. */
export class LoginError extends Error {
    kind: LoginErrorKind
    /** The HTTP status of the reply, if the server answered with an error. */
    status: number | undefined

    constructor(kind: LoginErrorKind, message: string, status?: number) {
        super(message)
        this.name = "LoginError"
        this.kind = kind
        this.status = status
    }
}

export function deviceName(userAgent: string): Device["name"] {
    return userAgent.includes("Android") ? "Grayjay Android" : "Grayjay Desktop"
}

export function deviceId(storage: Storage, random: () => string): string {
    const saved = storage.getItem("jellyfin.deviceId")
    if (saved) return saved
    const made = random()
    storage.setItem("jellyfin.deviceId", made)
    return made
}

export function authHeader(device: Device, version: string, token?: string): string {
    const base = `MediaBrowser Client="Grayjay", Device="${device.name}", DeviceId="${device.id}", Version="${version}"`
    return token === undefined ? base : `${base}, Token="${token}"`
}

type Call = { step: string; method: "GET" | "POST"; path: string; body?: unknown; authorization: string }

/** Sends one request to the server. It never reads the body into a message. */
async function call(server: string, request: Call, deps: Deps): Promise<unknown> {
    const headers: Record<string, string> = { Authorization: request.authorization }
    if (request.body !== undefined) headers["Content-Type"] = "application/json"
    let response: Response
    try {
        response = await deps.fetch(`${server}${request.path}`, {
            method: request.method,
            headers,
            ...(request.body === undefined ? {} : { body: JSON.stringify(request.body) }),
        })
    } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") throw error
        throw new LoginError("unreachable", `${request.step}: no answer`)
    }
    if (!response.ok) throw new LoginError("server", `${request.step}: HTTP ${response.status}`, response.status)
    const text = await response.text()
    try {
        return text ? JSON.parse(text) : null
    } catch {
        throw new LoginError("server", `${request.step}: the answer is not JSON`)
    }
}

function tokenFrom(answer: unknown, step: string): string {
    const token = typeof answer === "object" && answer !== null ? (answer as { AccessToken?: unknown }).AccessToken : undefined
    if (typeof token !== "string" || token === "") throw new LoginError("server", `${step}: the answer has no token`)
    return token
}

export async function passwordLogin(server: string, user: string, password: string, device: Device, version: string, deps: Deps): Promise<string> {
    const step = "Sign in with password"
    try {
        const answer = await call(
            server,
            { step, method: "POST", path: "/Users/AuthenticateByName", body: { Username: user, Pw: password }, authorization: authHeader(device, version) },
            deps,
        )
        return tokenFrom(answer, step)
    } catch (error) {
        if (error instanceof LoginError && error.status === 401) throw new LoginError("wrong-password", error.message, error.status)
        throw error
    }
}

export async function quickConnectLogin(
    server: string,
    device: Device,
    version: string,
    deps: Deps,
    onCode: (code: string) => void,
    signal?: AbortSignal,
): Promise<string> {
    const authorization = authHeader(device, version)
    const enabled = await call(server, { step: "Check Quick Connect", method: "GET", path: "/QuickConnect/Enabled", authorization }, deps)
    if (enabled !== true) throw new LoginError("quick-connect-off", "Quick Connect is off")
    const started = (await call(server, { step: "Start Quick Connect", method: "POST", path: "/QuickConnect/Initiate", authorization }, deps)) as {
        Secret?: unknown
        Code?: unknown
    } | null
    if (typeof started?.Secret !== "string" || typeof started.Code !== "string") throw new LoginError("server", "Start Quick Connect: the answer has no code")
    const secret = started.Secret
    onCode(started.Code)
    const begin = deps.now()
    while (deps.now() - begin < POLL_LIMIT_MS) {
        await deps.sleep(POLL_INTERVAL_MS)
        // The wait can end after the time limit. Then no poll follows.
        if (deps.now() - begin >= POLL_LIMIT_MS) break
        if (signal?.aborted) throw new DOMException("Quick Connect was cancelled.", "AbortError")
        const status = (await call(
            server,
            { step: "Check the code", method: "GET", path: `/QuickConnect/Connect?secret=${encodeURIComponent(secret)}`, authorization },
            deps,
        )) as { Authenticated?: unknown } | null
        if (signal?.aborted) throw new DOMException("Quick Connect was cancelled.", "AbortError")
        if (status?.Authenticated === true) {
            const answer = await call(
                server,
                { step: "Sign in with Quick Connect", method: "POST", path: "/Users/AuthenticateWithQuickConnect", body: { Secret: secret }, authorization },
                deps,
            )
            return tokenFrom(answer, "Sign in with Quick Connect")
        }
    }
    throw new LoginError("timeout", "Quick Connect timed out")
}

/** The last request carries the token, so that Grayjay captures the Authorization header. Then the page goes to the completion address. */
export async function finishLogin(server: string, token: string, device: Device, version: string, doneUrl: string, deps: Deps): Promise<void> {
    await call(server, { step: "Check the sign-in", method: "GET", path: "/Users/Me", authorization: authHeader(device, version, token) }, deps)
    deps.navigate(doneUrl)
}

export function loginMessage(kind: LoginError["kind"], pagesOrigin: string): string {
    switch (kind) {
        case "wrong-password":
            return "The user name or the password is wrong."
        case "quick-connect-off":
            return "Quick Connect is off on this server. Sign in with your password."
        case "unreachable":
            return `The page cannot reach the server. Make sure that the address is correct and that the server is online. If both are true, Jellyfin or a proxy in front of it blocks ${pagesOrigin}. Ask the server administrator to permit it.`
        case "timeout":
            return "Nobody approved the code in time. Start Quick Connect again."
        case "server":
            return "The server gave an unexpected answer. Try again."
    }
}

function element<T extends HTMLElement>(doc: Document, id: string): T {
    const found = doc.getElementById(id)
    if (!found) throw new Error(`The page has no element with the ID ${id}.`)
    return found as T
}

function randomHex(): string {
    const bytes = new Uint8Array(16)
    crypto.getRandomValues(bytes)
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")
}

/** The placeholder that a proxy replaces with the server address when it serves the configuration. */
const SERVER_URL_PLACEHOLDER = "__SERVER_URL__"

/**
 * The address for the server field: the `server` argument of the login address if it is a valid https address,
 * otherwise the address that the page saved after the last sign-in. Grayjay opens the login page with the argument
 * when a proxy filled it in the configuration.
 */
export function initialServer(search: string, saved: string | null): string {
    const argument = new URLSearchParams(search).get("server")
    if (argument !== null && argument !== SERVER_URL_PLACEHOLDER) {
        const server = normalizeServer(argument)
        if (server.ok) return server.url
    }
    return saved ?? ""
}

export function startLoginPage(doc: Document, doneUrl: string, version: string): void {
    const field = element<HTMLInputElement>(doc, "server")
    const quickConnect = element<HTMLButtonElement>(doc, "quick-connect")
    const code = element<HTMLElement>(doc, "code")
    const form = element<HTMLFormElement>(doc, "password-form")
    const user = element<HTMLInputElement>(doc, "user")
    const password = element<HTMLInputElement>(doc, "password")
    const signIn = element<HTMLButtonElement>(doc, "sign-in")
    const message = element<HTMLElement>(doc, "message")

    const pagesOrigin = new URL(doneUrl).origin
    const device: Device = { name: deviceName(navigator.userAgent), id: deviceId(localStorage, randomHex) }
    const navigate = (url: string): void => {
        location.href = url
    }
    const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

    // Grayjay keeps the last Authorization header per host. After the request with the token, no request without it may follow.
    let finished = false
    const depsFor = (signal: AbortSignal): Deps => ({
        fetch: (input, init) => {
            const headers = new Headers(init?.headers)
            const withToken = (headers.get("Authorization") ?? "").includes("Token=")
            if (withToken) finished = true
            else if (finished || signal.aborted) return Promise.reject(new DOMException("The sign-in was cancelled.", "AbortError"))
            return fetch(input, { ...init, signal })
        },
        navigate,
        sleep,
        now: Date.now,
    })

    field.value = initialServer(location.search, localStorage.getItem("jellyfin.server"))
    let running: AbortController | undefined

    /** Cancels whichever flow runs and starts a new one. */
    const beginFlow = (): AbortController => {
        running?.abort()
        code.textContent = ""
        message.textContent = ""
        running = new AbortController()
        return running
    }

    /** Returns the clean server address, or nothing after it has shown why not. */
    const readServer = async (deps: Deps, signal: AbortSignal): Promise<string | undefined> => {
        const server = normalizeServer(field.value)
        if (!server.ok) {
            message.textContent = server.message
            return undefined
        }
        const check = await checkServer(server.url, deps.fetch)
        if (signal.aborted) return undefined
        if (check.kind === "not-jellyfin") {
            message.textContent = notJellyfinMessage(check.reason)
            return undefined
        }
        if (check.kind === "unreachable") {
            message.textContent = loginMessage("unreachable", pagesOrigin)
            return undefined
        }
        localStorage.setItem("jellyfin.server", server.url)
        field.value = server.url
        return server.url
    }

    const showError = (error: unknown): void => {
        if (error instanceof DOMException && error.name === "AbortError") return
        // An old Quick Connect code no longer works after an error.
        code.textContent = ""
        if (error instanceof LoginError) {
            message.textContent =
                error.kind === "server" ? `${loginMessage(error.kind, pagesOrigin)} (${error.message})` : loginMessage(error.kind, pagesOrigin)
        } else {
            message.textContent = "Something went wrong. Try again."
        }
    }

    quickConnect.addEventListener("click", async () => {
        if (finished) return
        const mine = beginFlow()
        const deps = depsFor(mine.signal)
        try {
            const server = await readServer(deps, mine.signal)
            if (!server || mine.signal.aborted) return
            const token = await quickConnectLogin(
                server,
                device,
                version,
                deps,
                (value) => {
                    if (!mine.signal.aborted)
                        code.textContent = `Your code is ${value}. Approve it in Jellyfin: open Quick Connect in your user settings and enter the code.`
                },
                mine.signal,
            )
            if (mine.signal.aborted) return
            await finishLogin(server, token, device, version, doneUrl, deps).catch((error: unknown) => {
                // The request with the token failed, so Grayjay has not captured a login. Let the user try again.
                finished = false
                throw error
            })
        } catch (error) {
            if (!mine.signal.aborted) showError(error)
        } finally {
            if (running === mine) running = undefined
        }
    })

    form.addEventListener("submit", async (event) => {
        event.preventDefault()
        if (finished) return
        const mine = beginFlow()
        const deps = depsFor(mine.signal)
        signIn.disabled = true
        try {
            const server = await readServer(deps, mine.signal)
            if (!server) return
            const token = await passwordLogin(server, user.value, password.value, device, version, deps)
            if (mine.signal.aborted) return
            await finishLogin(server, token, device, version, doneUrl, deps).catch((error: unknown) => {
                // The request with the token failed, so Grayjay has not captured a login. Let the user try again.
                finished = false
                throw error
            })
        } catch (error) {
            if (!mine.signal.aborted) showError(error)
        } finally {
            if (running === mine) running = undefined
            signIn.disabled = finished
            quickConnect.disabled = finished
        }
    })
}
