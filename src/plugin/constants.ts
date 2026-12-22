// Fixed values of the plugin. Nothing in this file changes at run time.

export type Kind = "v" | "p" | "c"
export type QueryValue = string | number | boolean | undefined

export const KIND_BY_TYPE: Record<string, Kind> = {
    Movie: "v",
    Episode: "v",
    MusicVideo: "v",
    Audio: "v",
    Series: "p",
    Season: "p",
    MusicAlbum: "p",
    Playlist: "p",
    BoxSet: "p",
    CollectionFolder: "c",
    UserView: "c",
    MusicArtist: "c",
}

/** The extra item fields that every list request asks for. */
export const FIELDS = "PrimaryImageAspectRatio,Overview,DateCreated,ChildCount,ParentId,RecursiveItemCount"

export const PAGE_SIZE = 50
/** The item type of the videos in a library, by `CollectionType`. */
export const CONTENT_TYPES: Record<string, string> = { movies: "Movie", tvshows: "Episode", music: "Audio" }
/** The item type of the playlists in a library, by `CollectionType`. */
export const PLAYLIST_TYPES: Record<string, string> = { movies: "BoxSet", tvshows: "Series", music: "MusicAlbum" }
export const LIBRARY_BY_TYPE: Record<string, string> = {
    Movie: "movies",
    BoxSet: "movies",
    Episode: "tvshows",
    Series: "tvshows",
    Season: "tvshows",
    Audio: "music",
    MusicAlbum: "music",
    MusicArtist: "music",
}

/** How a stream request signs in. A: the login client of Grayjay does it. B: the address carries the access token. */
export const STREAM_AUTH_WAY: "A" | "B" = "A"
/** The `maxQuality` setting is an index into this list. */
export const BITRATES = [120000000, 10000000, 4000000, 1500000]
export const TICKS_PER_SECOND = 10000000

export const DIRECT = {
    android: {
        video: { Container: "mp4,m4v,mkv,webm", VideoCodec: "h264,hevc,vp9,av1", AudioCodec: "aac,mp3,opus,flac,ac3,eac3" },
        audio: { Container: "mp3,flac,m4a,aac,ogg,opus,wav" },
    },
    desktop: {
        video: { Container: "mp4,m4v,webm", VideoCodec: "h264,vp9,av1", AudioCodec: "aac,mp3,opus,flac" },
        audio: { Container: "mp3,flac,m4a,aac,ogg,opus,wav" },
    },
}
