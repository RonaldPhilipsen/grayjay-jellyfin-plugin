// @vitest-environment happy-dom
import assert from "node:assert/strict"
import { afterEach, test, vi } from "vitest"

const qrState = { fail: false }
vi.mock("qrcode-generator", () => ({
    default: () => ({
        addData: () => undefined,
        make: () => {
            if (qrState.fail) throw new Error("code length overflow")
        },
        createSvgTag: () => "<svg></svg>",
    }),
}))

const { installLinks, startInstallPage } = await import("./install.ts")

test("installLinks encodes the server", () => {
    assert.deepEqual(installLinks("https://plugin.test", "https://example.org/jellyfin"), {
        configUrl: "https://plugin.test/JellyfinConfig.json?server=https%3A%2F%2Fexample.org%2Fjellyfin",
        grayjayUrl: "grayjay://plugin/https://plugin.test/JellyfinConfig.json?server=https%3A%2F%2Fexample.org%2Fjellyfin",
    })
})

function setup(reply: () => Response): Document {
    document.body.innerHTML = `
        <form id="install-form"><input id="server" /><button id="check" type="submit">Continue</button></form>
        <p id="message"></p>
        <section id="result" hidden>
            <a id="install-link" href="#">Install</a>
            <div id="qr"></div>
            <code id="config-url"></code> <button id="copy-config" type="button">Copy</button>
        </section>`
    vi.stubGlobal("fetch", async () => reply())
    startInstallPage(document, "https://plugin.test")
    return document
}

async function submit(doc: Document, server: string): Promise<void> {
    ;(doc.getElementById("server") as HTMLInputElement).value = server
    doc.getElementById("install-form")!.dispatchEvent(new Event("submit", { cancelable: true }))
    await vi.waitFor(() => assert.equal((doc.getElementById("check") as HTMLButtonElement).disabled, false))
    await new Promise((resolve) => setTimeout(resolve, 0))
}

const jellyfin = () => new Response(JSON.stringify({ ProductName: "Jellyfin Server" }))

afterEach(() => {
    qrState.fail = false
    vi.unstubAllGlobals()
})

test("the not-Jellyfin message names the reason", async () => {
    const doc = setup(() => new Response("missing", { status: 404 }))
    await submit(doc, "jf.example")
    assert.match(doc.getElementById("message")!.textContent ?? "", /\(HTTP 404\)/)
    assert.equal(doc.getElementById("result")!.hidden, true)
})

test("a QR code error still shows the install link", async () => {
    qrState.fail = true
    const doc = setup(jellyfin)
    await submit(doc, "jf.example")
    assert.equal(doc.getElementById("result")!.hidden, false)
    assert.match((doc.getElementById("install-link") as HTMLAnchorElement).href, /^grayjay:\/\/plugin\//)
    assert.equal(doc.getElementById("qr")!.innerHTML, "")
})

test("the copy button copies the configuration address", async () => {
    const copied: string[] = []
    const doc = setup(jellyfin)
    Object.defineProperty(navigator, "clipboard", {
        value: { writeText: async (text: string) => void copied.push(text) },
        configurable: true,
    })
    await submit(doc, "jf.example")
    doc.getElementById("copy-config")!.click()
    await vi.waitFor(() => assert.equal(doc.getElementById("copy-config")!.textContent, "Copied"))
    assert.deepEqual(copied, [doc.getElementById("config-url")!.textContent])
})
