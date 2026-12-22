import qrcode from "qrcode-generator"
import { checkServer, normalizeServer } from "./server.ts"

export function installLinks(pluginUrl: string, server: string): { configUrl: string; grayjayUrl: string } {
    const configUrl = `${pluginUrl}/JellyfinConfig.json?server=${encodeURIComponent(server)}`
    return { configUrl, grayjayUrl: `grayjay://plugin/${configUrl}` }
}

function element<T extends HTMLElement>(doc: Document, id: string): T {
    const found = doc.getElementById(id)
    if (!found) throw new Error(`The page has no element with the ID ${id}.`)
    return found as T
}

function qrSvg(text: string): string {
    const code = qrcode(0, "M")
    code.addData(text)
    code.make()
    return code.createSvgTag({ cellSize: 4, margin: 4, scalable: true })
}

export function startInstallPage(doc: Document, pluginUrl: string): void {
    const form = element<HTMLFormElement>(doc, "install-form")
    const field = element<HTMLInputElement>(doc, "server")
    const button = element<HTMLButtonElement>(doc, "check")
    const message = element<HTMLElement>(doc, "message")
    const result = element<HTMLElement>(doc, "result")
    const link = element<HTMLAnchorElement>(doc, "install-link")
    const qr = element<HTMLElement>(doc, "qr")
    const configText = element<HTMLElement>(doc, "config-url")

    const fail = (text: string): void => {
        message.textContent = text
        result.hidden = true
    }

    form.addEventListener("submit", async (event) => {
        event.preventDefault()
        message.textContent = ""
        result.hidden = true
        const server = normalizeServer(field.value)
        if (!server.ok) return fail(server.message)
        button.disabled = true
        message.textContent = "Checking the server."
        try {
            const check = await checkServer(server.url, fetch)
            if (check === "not-jellyfin") return fail("This address does not belong to a Jellyfin server. Check the address and try again.")
            const { configUrl, grayjayUrl } = installLinks(pluginUrl, server.url)
            link.href = grayjayUrl
            qr.innerHTML = qrSvg(grayjayUrl)
            configText.textContent = configUrl
            message.textContent =
                check === "unreachable"
                    ? "The page cannot check this server. The server may block requests from this page, or it may be offline. You can still install the plugin."
                    : ""
            result.hidden = false
        } finally {
            button.disabled = false
        }
    })
}
