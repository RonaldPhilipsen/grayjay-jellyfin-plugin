// The mapping from Jellyfin items to Grayjay objects: pictures, titles, authors, videos, playlists, and channels.

import type { BaseItem } from "../types.ts"
import { baseUrl } from "./api.ts"
import { itemUrl } from "./links.ts"

function platformId(id: string): PlatformID {
    return new PlatformID("Jellyfin", id, plugin.config.id)
}

/** The address of the best picture of an item, or "" if it has none. */
export function imageUrl(item: BaseItem, width: number): string {
    let id: string | undefined
    let tag: string | undefined
    if (item.ImageTags?.Primary) {
        id = item.Id
        tag = item.ImageTags.Primary
    } else if (item.AlbumPrimaryImageTag && item.AlbumId) {
        id = item.AlbumId
        tag = item.AlbumPrimaryImageTag
    } else if (item.SeriesPrimaryImageTag && item.SeriesId) {
        id = item.SeriesId
        tag = item.SeriesPrimaryImageTag
    } else if ((item.Type === "Audio" || item.Type === "MusicAlbum") && item.AlbumArtists?.[0]?.Id) {
        return artistImageUrl(item.AlbumArtists[0].Id, width)
    }
    if (id === undefined || tag === undefined) return ""
    return baseUrl() + "/Items/" + encodeURIComponent(id) + "/Images/Primary?tag=" + encodeURIComponent(tag) + "&fillWidth=" + width + "&quality=90"
}

/**
 * The address of a wide picture for a video thumbnail. Grayjay shows a video thumbnail in a wide box and stretches it,
 * so a movie poster looks wrong. A primary picture that is wide (an episode still) comes first, then the thumb and
 * backdrop pictures of the item and of its parent. Without one of them the address is that of imageUrl.
 */
function videoImageUrl(item: BaseItem, width: number): string {
    const ratio = item.PrimaryImageAspectRatio ?? (item.Type === "Episode" ? 16 / 9 : 0)
    const picture = (id: string, path: string, tag: string): string =>
        baseUrl() + "/Items/" + encodeURIComponent(id) + "/Images/" + path + "?tag=" + encodeURIComponent(tag) + "&fillWidth=" + width + "&quality=90"
    if (item.ImageTags?.Primary && ratio >= 1.3) return picture(item.Id, "Primary", item.ImageTags.Primary)
    if (item.ImageTags?.Thumb) return picture(item.Id, "Thumb", item.ImageTags.Thumb)
    if (item.BackdropImageTags?.[0]) return picture(item.Id, "Backdrop/0", item.BackdropImageTags[0])
    if (item.ParentThumbItemId && item.ParentThumbImageTag) return picture(item.ParentThumbItemId, "Thumb", item.ParentThumbImageTag)
    if (item.ParentBackdropItemId && item.ParentBackdropImageTags?.[0]) {
        return picture(item.ParentBackdropItemId, "Backdrop/0", item.ParentBackdropImageTags[0])
    }
    return imageUrl(item, width)
}

/** The picture of an artist. A track or album has no tag for it, so the address has no tag value. */
function artistImageUrl(artistId: string, width: number): string {
    return baseUrl() + "/Items/" + encodeURIComponent(artistId) + "/Images/Primary?fillWidth=" + width + "&quality=90"
}

function twoDigits(n: number): string {
    return n < 10 ? "0" + n : String(n)
}

export function titleOf(item: BaseItem): string {
    const name = item.Name ?? ""
    if (item.Type !== "Episode") return name
    const series = item.SeriesName ?? ""
    if (item.ParentIndexNumber === undefined || item.IndexNumber === undefined) return series + " - " + name
    return series + " - S" + twoDigits(item.ParentIndexNumber) + "E" + twoDigits(item.IndexNumber) + " - " + name
}

export function authorOf(item: BaseItem, library?: BaseItem): PlatformAuthorLink {
    if (item.Type === "Audio" || item.Type === "MusicAlbum") {
        const artist = item.AlbumArtists?.[0]
        if (artist?.Id) {
            return new PlatformAuthorLink(platformId(artist.Id), artist.Name ?? "Unknown artist", itemUrl(artist.Id, "c"), artistImageUrl(artist.Id, 100))
        }
        // Without an artist ID there is no artist channel. The link goes to the library, as for other items.
        const name = artist?.Name || item.AlbumArtist || "Unknown artist"
        if (library) return new PlatformAuthorLink(platformId(library.Id), name, itemUrl(library.Id, "c"))
        return new PlatformAuthorLink(platformId("jellyfin"), name, baseUrl())
    }
    if (library) {
        return new PlatformAuthorLink(platformId(library.Id), library.Name ?? "Jellyfin", itemUrl(library.Id, "c"), imageUrl(library, 100) || undefined)
    }
    return new PlatformAuthorLink(platformId("jellyfin"), "Jellyfin", baseUrl())
}

/** Unix time of the premiere date, then of the creation date, then 0. */
function datetimeOf(item: BaseItem): number {
    for (const text of [item.PremiereDate, item.DateCreated]) {
        if (!text) continue
        const ms = Date.parse(text)
        if (!isNaN(ms)) return Math.floor(ms / 1000)
    }
    return 0
}

export function videoFields(item: BaseItem, library?: BaseItem): IPlatformVideoDef {
    const url = itemUrl(item.Id, "v")
    const thumbnails: Thumbnail[] = []
    for (const width of [320, 720]) {
        const address = videoImageUrl(item, width)
        if (address !== "") thumbnails.push(new Thumbnail(address, width))
    }
    return {
        id: platformId(item.Id),
        name: titleOf(item),
        thumbnails: new Thumbnails(thumbnails),
        author: authorOf(item, library),
        datetime: datetimeOf(item),
        duration: Math.floor((item.RunTimeTicks ?? 0) / 10000000),
        viewCount: 0,
        url,
        shareUrl: url,
        isLive: false,
    }
}

export function toVideo(item: BaseItem, library?: BaseItem): PlatformVideo {
    return new PlatformVideo(videoFields(item, library))
}

/** The overview, then the year, the genres, and the rating, each on its own line. */
export function describe(item: BaseItem): string {
    const lines: string[] = []
    if (item.ProductionYear !== undefined) lines.push(String(item.ProductionYear))
    if (item.Genres !== undefined && item.Genres.length > 0) lines.push(item.Genres.join(", "))
    if (item.CommunityRating !== undefined) lines.push(String(item.CommunityRating))
    const facts = lines.join("\n")
    const overview = item.Overview ?? ""
    return overview !== "" && facts !== "" ? overview + "\n\n" + facts : overview + facts
}

/** The fields that a playlist and its details share. */
export function playlistFields(
    item: BaseItem,
    library?: BaseItem,
): IPlatformPlaylistDef & { id: PlatformID; name: string; author: PlatformAuthorLink; url: string } {
    const picture = imageUrl(item, 320)
    const count = item.Type === "Series" ? (item.RecursiveItemCount ?? item.ChildCount) : item.ChildCount
    return {
        id: platformId(item.Id),
        name: item.Name ?? "",
        thumbnails: new Thumbnails(picture === "" ? [] : [new Thumbnail(picture, 320)]),
        author: authorOf(item, library),
        datetime: datetimeOf(item),
        url: itemUrl(item.Id, "p"),
        videoCount: count ?? 0,
        thumbnail: picture,
    }
}

export function toPlaylist(item: BaseItem, library?: BaseItem): PlatformPlaylist {
    return new PlatformPlaylist(playlistFields(item, library))
}

export function toChannel(item: BaseItem): PlatformChannel {
    const backdrop = item.BackdropImageTags?.[0]
    return new PlatformChannel({
        id: platformId(item.Id),
        name: item.Name ?? "",
        thumbnail: imageUrl(item, 400),
        ...(backdrop
            ? {
                  banner:
                      baseUrl() +
                      "/Items/" +
                      encodeURIComponent(item.Id) +
                      "/Images/Backdrop?tag=" +
                      encodeURIComponent(backdrop) +
                      "&fillWidth=1280&quality=90",
              }
            : {}),
        description: item.Overview ?? "",
        url: itemUrl(item.Id, "c"),
    })
}
