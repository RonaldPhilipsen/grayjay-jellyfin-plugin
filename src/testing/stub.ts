// Test stand-ins for the Grayjay globals.

type Reply = { code: number; body: unknown }
/** A fixed reply, or a function that makes the reply from the request body. */
type Route = Reply | ((body: string | undefined) => Reply)
type RecordedRequest = { method: string; url: string; body?: string; auth: boolean }
type StubOptions = {
    platform?: "desktop" | "android"
    loggedIn?: boolean
    routes?: Record<string, Route>
}

/** Makes a class that keeps the fields of its constructor object. */
function fieldsClass(pluginType: string) {
    return class {
        plugin_type = pluginType
        constructor(fields: object = {}) {
            Object.assign(this, fields)
        }
    }
}

class PlatformID {
    platform: string
    value: string
    pluginId: string
    claimType: number
    claimFieldType: number
    constructor(platform: string, id: string, pluginId: string, claimType = 0, claimFieldType = -1) {
        this.platform = platform
        this.value = id
        this.pluginId = pluginId
        this.claimType = claimType
        this.claimFieldType = claimFieldType
    }
}
class Thumbnail {
    url: string
    quality: number
    constructor(url: string, quality: number) {
        this.url = url
        this.quality = quality
    }
}
class Thumbnails {
    sources: Thumbnail[]
    constructor(sources: Thumbnail[]) {
        this.sources = sources
    }
}
class PlatformAuthorLink {
    id: PlatformID
    name: string
    url: string
    thumbnail: string | undefined
    subscribers: number | undefined
    membershipUrl: string | undefined
    constructor(id: PlatformID, name: string, url: string, thumbnail?: string, subscribers?: number, membershipUrl?: string) {
        this.id = id
        this.name = name
        this.url = url
        this.thumbnail = thumbnail
        this.subscribers = subscribers
        this.membershipUrl = membershipUrl
    }
}
const PlatformVideo = fieldsClass("PlatformVideo")
const PlatformVideoDetails = fieldsClass("PlatformVideoDetails")
const PlatformChannel = fieldsClass("PlatformChannel")
const PlatformPlaylist = fieldsClass("PlatformPlaylist")
const PlatformPlaylistDetails = fieldsClass("PlatformPlaylistDetails")
/** Grayjay's own `VideoUrlSource` constructor (source.js) does not copy `priority`, so the stand-in leaves it out too. */
class VideoUrlSource extends fieldsClass("VideoUrlSource") {
    constructor(fields: object = {}) {
        super(fields)
        delete (this as { priority?: unknown }).priority
    }
}
const AudioUrlSource = fieldsClass("AudioUrlSource")
const HLSSource = fieldsClass("HLSSource")
class RatingLikes {
    likes: number
    constructor(likes: number) {
        this.likes = likes
    }
}
class VideoSourceDescriptor {
    plugin_type = "MuxVideoSourceDescriptor"
    videoSources: unknown[]
    constructor(videoSources: unknown[]) {
        this.videoSources = videoSources
    }
}
class UnMuxVideoSourceDescriptor {
    plugin_type = "UnMuxVideoSourceDescriptor"
    videoSources: unknown[]
    audioSources: unknown[]
    constructor(videoSources: unknown[], audioSources: unknown[] = []) {
        this.videoSources = videoSources
        this.audioSources = audioSources
    }
}
class ResultCapabilities {
    types: unknown[]
    sorts: unknown[]
    filters: unknown[]
    constructor(types: unknown[], sorts: unknown[], filters: unknown[]) {
        this.types = types
        this.sorts = sorts
        this.filters = filters
    }
}

class Pager<T> {
    results: T[]
    hasMore: boolean
    constructor(results: T[], hasMore: boolean) {
        this.results = results
        this.hasMore = hasMore
    }
    hasMorePagers(): boolean {
        return this.hasMore
    }
    nextPage(): this {
        return this
    }
}
class ContentPager extends Pager<unknown> {}
class VideoPager extends Pager<unknown> {}
class ChannelPager extends Pager<unknown> {}
class PlaylistPager extends Pager<unknown> {}
class CommentPager extends Pager<unknown> {}

class PlaybackTracker {
    interval: number
    constructor(interval: number) {
        this.interval = interval
    }
    onInit(): void {}
    onProgress(): void {}
    onConcluded(): void {}
}

class ScriptException extends Error {
    constructor(type: string, msg?: string) {
        super(msg ?? type)
        this.name = "ScriptException"
    }
}
class UnavailableException extends ScriptException {}
class LoginRequiredException extends ScriptException {}
class CaptchaRequiredException extends Error {}

const classes = {
    PlatformID,
    Thumbnail,
    Thumbnails,
    PlatformAuthorLink,
    PlatformVideo,
    PlatformVideoDetails,
    PlatformChannel,
    PlatformPlaylist,
    PlatformPlaylistDetails,
    VideoUrlSource,
    AudioUrlSource,
    HLSSource,
    VideoSourceDescriptor,
    UnMuxVideoSourceDescriptor,
    RatingLikes,
    ResultCapabilities,
    ContentPager,
    VideoPager,
    ChannelPager,
    PlaylistPager,
    CommentPager,
    PlaybackTracker,
    ScriptException,
    UnavailableException,
    LoginRequiredException,
    CaptchaRequiredException,
}

const Type = {
    Source: { Dash: "DASH", HLS: "HLS", STATIC: "Static" },
    Feed: { Videos: "VIDEOS", Live: "LIVE", Mixed: "MIXED", Shorts: "SHORTS" },
    Order: { Chronological: "CHRONOLOGICAL", Views: "Most played", Favorites: "Most favorited", Oldest: "Oldest" },
    Text: { RAW: 0, HTML: 1, MARKUP: 2 },
    Chapter: { NORMAL: 0, SKIPPABLE: 5, SKIP: 6, SKIPONCE: 7 },
}
const Language = {
    UNKNOWN: "Unknown",
    ARABIC: "ar",
    SPANISH: "es",
    FRENCH: "fr",
    HINDI: "hi",
    INDONESIAN: "id",
    KOREAN: "ko",
    PORTUGUESE: "pt",
    RUSSIAN: "ru",
    THAI: "th",
    TURKISH: "tr",
    VIETNAMESE: "vi",
    ENGLISH: "en",
    GERMAN: "de",
}

/**
 * Installs the globals and returns the list of recorded requests.
 * An existing `source` object stays, because the script sets its functions only once, at import.
 * Everything else starts new on each call.
 * `target` is `globalThis`, or the context object of a `node:vm` script.
 */
export function installStub(options: StubOptions = {}, target: object = globalThis): { requests: RecordedRequest[] } {
    const routes = options.routes ?? {}
    const requests: RecordedRequest[] = []
    const g = target as Record<string, unknown>

    function answer(method: string, url: string, body: string | undefined, auth: boolean) {
        const request: RecordedRequest = { method, url, auth: auth === true }
        if (body !== undefined) request.body = body
        requests.push(request)
        const path = new URL(url).pathname
        const found = routes[`${method} ${path}`]
        const route = typeof found === "function" ? found(body) : found
        const code = route?.code ?? 404
        const payload = route?.body
        return {
            code,
            body: typeof payload === "string" ? payload : payload === undefined ? "" : JSON.stringify(payload),
            headers: {},
            url,
            isOk: code >= 200 && code < 300,
        }
    }

    const asText = (body: string | Uint8Array) => (typeof body === "string" ? body : new TextDecoder().decode(body))

    Object.assign(g, classes)
    g["Type"] = Type
    g["Language"] = Language
    g["log"] = () => {}
    g["plugin"] = {
        config: { id: "7020876f-b3e9-4efa-b655-123398fdcc96", sourceUrl: "https://plugin.test/JellyfinConfig.json?server=https%3A%2F%2Fjf.test" },
        settings: {},
    }
    g["bridge"] = {
        isLoggedIn: () => options.loggedIn ?? true,
        toast: () => {},
        throwTest: (message: string) => {
            throw new Error(message)
        },
        buildPlatform: options.platform ?? "desktop",
    }
    g["http"] = {
        getDefaultClient: () => ({ clientId: "client-1" }),
        GET: (url: string, _headers: unknown, auth: boolean) => answer("GET", url, undefined, auth),
        POST: (url: string, body: string | Uint8Array, _headers: unknown, auth: boolean) => answer("POST", url, asText(body), auth),
        request: (method: string, url: string, _headers: unknown, auth: boolean) => answer(method, url, undefined, auth),
        requestWithBody: (method: string, url: string, body: string | Uint8Array, _headers: unknown, auth: boolean) => answer(method, url, asText(body), auth),
    }
    if (g["source"] === undefined) g["source"] = {}

    return { requests }
}
