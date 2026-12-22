// Shared helpers of the plugin tests: the loaded script, fixtures, routes, and views of the Grayjay objects.
// The entry file sets the `source` functions when it loads. The setup file installs the globals before that.

import "../JellyfinScript.ts"
import { readFileSync } from "node:fs"
import { itemUrl } from "../plugin/links.ts"
import { toChannel, toPlaylist, toVideo } from "../plugin/mapping.ts"
import type { BaseItem, PlaybackInfoResponse } from "../types.ts"

export const jellyfin = source as Required<JellyfinSource>

/** The fields of the Grayjay objects. The type package does not declare them all. */
type Mapped = {
    name: string
    url: string
    shareUrl: string
    duration: number
    datetime: number
    isLive: boolean
    videoCount: number
    description: string
    thumbnail: string
    banner: string | undefined
    thumbnails: { sources: { url: string; quality: number }[] }
    author: { name: string; url: string }
}
export const view = (value: unknown) => value as Mapped
export const video = (...args: Parameters<typeof toVideo>) => view(toVideo(...args))
export const playlist = (...args: Parameters<typeof toPlaylist>) => view(toPlaylist(...args))
export const channel = (...args: Parameters<typeof toChannel>) => view(toChannel(...args))

export function fixture(name: string): BaseItem {
    return JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8")) as BaseItem
}

export type Route = { code: number; body: unknown }
export const me: Route = { code: 200, body: { Id: "u1", Name: "n" } }
export const movies = { Id: "movies", Name: "Movies", CollectionType: "movies" }
export const shows = { Id: "shows", Name: "Shows", CollectionType: "tvshows" }
export const music = { Id: "music", Name: "Music", CollectionType: "music" }
export const base: Record<string, Route> = {
    "GET /Users/Me": me,
    "GET /UserViews": { code: 200, body: { Items: [movies, shows], TotalRecordCount: 2 } },
}
export const musicBase: Record<string, Route> = {
    "GET /Users/Me": me,
    "GET /UserViews": { code: 200, body: { Items: [music], TotalRecordCount: 1 } },
}
export const page = (items: BaseItem[], total: number): Route => ({ code: 200, body: { Items: items, TotalRecordCount: total } })
export const episode = fixture("episode.json")
export const series = { ...fixture("series.json"), Id: "s1" }
export const movie = fixture("movie.json")
export const track = fixture("track.json")
export const artist = fixture("artist.json")
export const album = fixture("album.json")
export const movieItem = { Id: "m1", Type: "Movie", Name: "M1" }

/** A pager of any kind, with the fields that the tests read. */
export type AnyPager = { results: unknown[]; hasMore: boolean; nextPage(): AnyPager }
export const lastUrl = (stub: { requests: { url: string }[] }) => stub.requests.at(-1)?.url ?? ""
/** The last request to /Items, because the mapping of results can ask for the libraries after it. */
export const lastItemsUrl = (stub: { requests: { url: string }[] }) => stub.requests.findLast((r) => r.url.includes("/Items?"))?.url ?? ""
export const urlsTo = (stub: { requests: { url: string }[] }, path: string) => stub.requests.filter((r) => new URL(r.url).pathname === path).map((r) => r.url)

export const playback = (name: string) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8")) as PlaybackInfoResponse
export const movieUrl = () => itemUrl(movie.Id, "v")

/** The routes for one movie: its item and its playback info. */
export function detailsRoutes(info: string | PlaybackInfoResponse, item: BaseItem = movie): Record<string, Route> {
    return {
        ...base,
        ["GET /Items/" + item.Id]: { code: 200, body: item },
        ["POST /Items/" + item.Id + "/PlaybackInfo"]: { code: 200, body: typeof info === "string" ? playback(info) : info },
    }
}

/** A PlaybackInfo route that answers by the EnableDirectPlay value of the request. */
export function playbackByDirect(direct: PlaybackInfoResponse, converted: { code: number; body: unknown }) {
    return (body: string | undefined) =>
        (JSON.parse(body ?? "{}") as { EnableDirectPlay?: boolean }).EnableDirectPlay === false ? converted : { code: 200, body: direct }
}

export type Source = { url: string; name: string; requestModifier?: { options: { applyAuthClient: string } } }

export const homeRoutes: Record<string, Route> = {
    ...base,
    "GET /UserItems/Resume": page([movieItem], 1),
    "GET /Shows/NextUp": page([{ ...episode, Id: "e1" }], 1),
    "GET /Items/Latest": { code: 200, body: [{ Id: "l1", Type: "Movie", Name: "L1" }] },
}

export const trackerRoutes: Record<string, Route> = {
    "POST /Sessions/Playing": { code: 204, body: "" },
    "POST /Sessions/Playing/Progress": { code: 204, body: "" },
    "POST /Sessions/Playing/Stopped": { code: 204, body: "" },
}

export const sent = (request: { body?: string } | undefined) => JSON.parse(request?.body ?? "{}")
