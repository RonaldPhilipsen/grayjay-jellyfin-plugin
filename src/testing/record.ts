// Records server replies as fixtures. It makes them anonymous before it writes them.
// Usage: JELLYFIN_URL=... JELLYFIN_TEST_USER=... JELLYFIN_TEST_PASSWORD=... node src/testing/record.ts
import { mkdirSync, writeFileSync } from "node:fs"

const FIELDS = "PrimaryImageAspectRatio,Overview,DateCreated,ChildCount,ParentId"
const OUT = new URL("./fixtures/", import.meta.url)
const FAKE_SERVER = "https://jf.test"

type Json = null | boolean | number | string | Json[] | { [key: string]: Json }
type Obj = { [key: string]: Json }

const serverUrl = (process.env["JELLYFIN_URL"] ?? "").replace(/\/+$/, "")
const user = process.env["JELLYFIN_TEST_USER"] ?? ""
const password = process.env["JELLYFIN_TEST_PASSWORD"] ?? ""
if (!serverUrl || !user || !password) throw new Error("Set JELLYFIN_URL, JELLYFIN_TEST_USER, and JELLYFIN_TEST_PASSWORD")

const CLIENT = 'MediaBrowser Client="Fixture recorder", Device="dev", DeviceId="fixture-recorder", Version="0.0.1"'
let token = ""

async function call(method: "GET" | "POST", path: string, body?: unknown): Promise<Obj> {
    const headers: Record<string, string> = { Authorization: CLIENT + (token ? `, Token="${token}"` : ""), Accept: "application/json" }
    if (body !== undefined) headers["Content-Type"] = "application/json"
    const response = await fetch(serverUrl + path, { method, headers, body: body === undefined ? null : JSON.stringify(body) })
    if (!response.ok) throw new Error(`${method} ${path.split("?")[0]} failed (${response.status})`)
    const text = await response.text()
    return text ? (JSON.parse(text) as Obj) : {}
}

// ----- Anonymizing -----

const DROP = new Set([
    "Path",
    "ProviderIds",
    "ExternalUrls",
    "People",
    "Taglines",
    "RemoteTrailers",
    "ImageBlurHashes",
    "UserData",
    "Trickplay",
    "Filename",
    "FileName",
    "Comment",
    "MediaAttachments",
    "Chapters",
    "LocalTrailerCount",
])
const NAME_KEYS = new Set(["OriginalTitle", "SortName", "ForcedSortName", "SeriesName", "SeasonName", "Album", "AlbumArtist"])
const TYPE_LABEL: Record<string, string> = {
    Movie: "Movie",
    Series: "Show",
    Season: "Season",
    Episode: "Episode",
    MusicAlbum: "Album",
    Audio: "Track",
    MusicArtist: "Artist",
    BoxSet: "Collection",
    Playlist: "Playlist",
    MusicVideo: "Music video",
}
const LIBRARY_LABEL: Record<string, string> = { movies: "Movies", tvshows: "Shows", music: "Music" }

/** Gives the same placeholder to the same original text. */
const assigned = new Map<string, string>()
const counters = new Map<string, number>()
const originals = new Set<string>()
function placeholder(label: string, original: string): string {
    const key = label + "\u0000" + original
    let value = assigned.get(key)
    if (value === undefined) {
        const n = (counters.get(label) ?? 0) + 1
        counters.set(label, n)
        value = `${label} ${n}`
        assigned.set(key, value)
    }
    if (original.length >= 3 && label !== "Stream") originals.add(original)
    return value
}

function scrubText(text: string): string {
    let result = text.split(serverUrl).join(FAKE_SERVER)
    if (token) result = result.split(token).join("TOKEN")
    return result.replace(/(api_key|ApiKey|AccessToken)=[^&"\s]*/gi, "$1=TOKEN")
}

/** Placeholder label for a `Name` field, from the object that holds it and the key it sits under. */
function nameLabel(node: Obj, parentKey: string): string | null {
    if (parentKey === "MediaSources") return "Version"
    if (parentKey === "ArtistItems" || parentKey === "AlbumArtists") return "Artist"
    if (parentKey === "GenreItems") return "Genre"
    if (parentKey === "Studios") return "Studio"
    if (parentKey === "People") return "Person"
    if (parentKey === "Tags") return "Tag"
    if (node["Type"] === "CollectionFolder" || node["Type"] === "UserView") return "Library"
    const type = node["Type"]
    return typeof type === "string" ? (TYPE_LABEL[type] ?? "Item") : null
}

function walk(node: Json, parentKey: string, itemType: string): Json {
    if (typeof node === "string") return scrubText(node)
    if (node === null || typeof node !== "object") return node
    if (Array.isArray(node)) {
        if (parentKey === "Artists" || parentKey === "Genres" || parentKey === "Tags" || parentKey === "Studios") {
            const label = parentKey === "Artists" ? "Artist" : parentKey === "Genres" ? "Genre" : parentKey === "Tags" ? "Tag" : "Studio"
            return node.map((entry) => (typeof entry === "string" ? placeholder(label, entry) : walk(entry, parentKey, itemType)))
        }
        return node.map((entry) => walk(entry, parentKey, itemType))
    }
    const out: Obj = {}
    const type = typeof node["Type"] === "string" ? node["Type"] : ""
    const here = parentKey === "MediaSources" || parentKey === "MediaStreams" ? itemType : type || itemType
    for (const [key, value] of Object.entries(node)) {
        if (DROP.has(key)) continue
        if (key === "ServerId") {
            out[key] = "SERVERID"
        } else if (key === "Overview") {
            out[key] = "Overview text."
        } else if (key === "Name" && typeof value === "string") {
            const label = nameLabel(node, parentKey)
            if (node["Type"] === "CollectionFolder" || node["Type"] === "UserView") {
                const collection = typeof node["CollectionType"] === "string" ? node["CollectionType"] : ""
                out[key] = LIBRARY_LABEL[collection] ?? "Library " + (collection || "mixed")
                originals.add(value)
            } else {
                out[key] = label === null ? scrubText(value) : placeholder(label, value)
            }
        } else if (NAME_KEYS.has(key) && typeof value === "string") {
            const label =
                key === "SeriesName"
                    ? "Show"
                    : key === "SeasonName"
                      ? "Season"
                      : key === "Album"
                        ? "Album"
                        : key === "AlbumArtist"
                          ? "Artist"
                          : (TYPE_LABEL[here] ?? "Item")
            out[key] = placeholder(label, value)
        } else if (parentKey === "MediaStreams" && (key === "Title" || key === "DisplayTitle") && typeof value === "string") {
            out[key] = placeholder("Stream", value)
        } else if (key === "TranscodingUrl" && typeof value === "string") {
            out[key] = scrubText(value)
        } else {
            out[key] = walk(value, key, here)
        }
    }
    return out
}

function anonymize(reply: Obj): Obj {
    const result = walk(reply, "", "") as Obj
    // A second pass finds any original text that the rules missed.
    let text = JSON.stringify(result).toLowerCase()
    // Placeholders and generic names may look like an original, so they are removed first.
    for (const value of [...assigned.values(), "Movies", "Shows", "Music", "Library"]) text = text.split(value.toLowerCase()).join("")
    for (const original of originals) {
        if (original.length < 4) continue
        if (["movies", "shows", "music"].includes(original.toLowerCase())) continue
        if (text.includes(original.toLowerCase())) {
            const at = text.indexOf(original.toLowerCase())
            throw new Error("Original text left in a fixture: " + original.slice(0, 2) + "... near: " + text.slice(Math.max(0, at - 60), at + 20))
        }
    }
    if (text.includes(new URL(serverUrl).host.toLowerCase())) throw new Error("The server host is left in a fixture")
    return result
}

function save(name: string, reply: Obj): void {
    writeFileSync(new URL(name, OUT), JSON.stringify(anonymize(reply), null, 2) + "\n")
    console.log("wrote", name)
}

// ----- Recording -----

const DIRECT_PROFILE = {
    MaxStreamingBitrate: 120000000,
    DirectPlayProfiles: [{ Type: "Video" }, { Type: "Audio" }],
    TranscodingProfiles: [],
}
const CONVERT_PROFILE = {
    MaxStreamingBitrate: 120000000,
    DirectPlayProfiles: [],
    TranscodingProfiles: [
        { Container: "ts", Type: "Video", VideoCodec: "h264", AudioCodec: "aac", Protocol: "hls", Context: "Streaming" },
        { Container: "ts", Type: "Audio", AudioCodec: "aac", Protocol: "hls", Context: "Streaming" },
    ],
}

async function items(uid: string, query: string): Promise<Obj[]> {
    const reply = await call("GET", `/Items?userId=${uid}&recursive=true&fields=${FIELDS}&${query}`)
    return (reply["Items"] ?? []) as Obj[]
}

async function main(): Promise<void> {
    mkdirSync(OUT, { recursive: true })
    const login = await call("POST", "/Users/AuthenticateByName", { Username: user, Pw: password })
    token = String(login["AccessToken"])
    try {
        const uid = String((login["User"] as Obj)["Id"])
        save("views.json", await call("GET", `/UserViews?userId=${uid}`))

        const one = async (name: string, query: string): Promise<Obj> => {
            const found = (await items(uid, query + "&limit=1"))[0]
            if (!found) throw new Error("No item for " + name)
            save(name, found)
            return found
        }
        await one("series.json", "includeItemTypes=Series")
        await one("episode.json", "includeItemTypes=Episode")
        await one("album.json", "includeItemTypes=MusicAlbum")
        // The track must have a cover, so that the mapping tests can check the album picture.
        const tracks = await items(uid, "includeItemTypes=Audio&limit=50")
        const track = tracks.find((t) => typeof t["AlbumId"] === "string" && typeof t["AlbumPrimaryImageTag"] === "string") ?? tracks[0]
        if (!track) throw new Error("No track")
        save("track.json", track)
        await one("artist.json", "includeItemTypes=MusicArtist")

        const movies = (await items(uid, "includeItemTypes=Movie&limit=10")).filter((m) => typeof m["Id"] === "string")
        if (movies.length === 0) throw new Error("No movie")
        const info = (id: string, profile: unknown) => call("POST", `/Items/${id}/PlaybackInfo?userId=${uid}`, { UserId: uid, DeviceProfile: profile })
        let chosen = movies[0] as Obj
        let direct = await info(String(chosen["Id"]), DIRECT_PROFILE)
        const canDirect = (reply: Obj) =>
            ((reply["MediaSources"] ?? []) as Obj[]).some((s) => s["SupportsDirectPlay"] === true || s["SupportsDirectStream"] === true)
        for (const candidate of movies) {
            if (canDirect(direct)) break
            chosen = candidate
            direct = await info(String(chosen["Id"]), DIRECT_PROFILE)
        }
        console.log("direct playback possible:", canDirect(direct))
        save("movie.json", chosen)
        save("playbackinfo-direct.json", direct)
        save("playbackinfo-convert.json", await info(String(chosen["Id"]), CONVERT_PROFILE))
        save("playbackinfo-audio.json", await info(String(track["Id"]), DIRECT_PROFILE))
    } finally {
        await call("POST", "/Sessions/Logout").catch(() => console.log("sign-out failed"))
        console.log("signed out")
    }
}

await main()
