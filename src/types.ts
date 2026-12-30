// Types of Jellyfin replies. Each type has only the fields that the plugin uses.

export type NameIdPair = {
    Name?: string
    Id?: string
}

export type BaseItem = {
    Id: string
    Name?: string
    Type?: string
    CollectionType?: string
    Overview?: string
    DateCreated?: string
    PremiereDate?: string
    RunTimeTicks?: number
    ChildCount?: number
    RecursiveItemCount?: number
    ParentId?: string
    IndexNumber?: number
    ParentIndexNumber?: number
    SeriesName?: string
    SeriesId?: string
    SeriesPrimaryImageTag?: string
    AlbumId?: string
    AlbumPrimaryImageTag?: string
    AlbumArtist?: string
    AlbumArtists?: NameIdPair[]
    ImageTags?: { Primary?: string; Thumb?: string }
    BackdropImageTags?: string[]
    PrimaryImageAspectRatio?: number
    ParentThumbItemId?: string
    ParentThumbImageTag?: string
    ParentBackdropItemId?: string
    ParentBackdropImageTags?: string[]
    ProductionYear?: number
    CommunityRating?: number
    Genres?: string[]
    Chapters?: ChapterInfo[]
    UserData?: { PlaybackPositionTicks?: number; LastPlayedDate?: string }
}

export type ItemsResult = {
    Items: BaseItem[]
    TotalRecordCount: number
}

export type UserDto = {
    Id: string
    Name: string
}

export type ChapterInfo = {
    Name?: string
    StartPositionTicks?: number
}

export type MediaStream = {
    Type?: string
    Codec?: string
    Index?: number
    DisplayTitle?: string
    Title?: string
    Language?: string
    Width?: number
    Height?: number
    BitRate?: number
    IsTextSubtitleStream?: boolean
}

export type MediaSourceInfo = {
    Id: string
    Name?: string
    Container?: string
    ETag?: string
    Bitrate?: number
    RunTimeTicks?: number
    SupportsDirectPlay?: boolean
    SupportsDirectStream?: boolean
    TranscodingUrl?: string
    MediaStreams?: MediaStream[]
}

export type PlaybackInfoResponse = {
    MediaSources?: MediaSourceInfo[]
    PlaySessionId?: string
}

export type DirectPlayProfile = {
    Container: string
    Type: "Video" | "Audio"
    VideoCodec?: string
    AudioCodec?: string
}

export type TranscodingProfile = {
    Container: string
    Type: "Video" | "Audio"
    VideoCodec?: string
    AudioCodec: string
    Protocol: string
    Context: string
    MaxAudioChannels?: string
    MinSegments?: string
    BreakOnNonKeyFrames?: boolean
}

export type ProfileCondition = {
    Condition: "NotEquals" | "LessThanEqual"
    Property: "VideoRangeType" | "Width" | "Height"
    Value: string
    IsRequired: boolean
}

/** Limits for a codec. `Conditions` apply if the source file matches all `ApplyConditions`. */
export type CodecProfile = {
    Type: "Video"
    Container: string
    SubContainer: string
    Codec: string
    ApplyConditions: ProfileCondition[]
    Conditions: ProfileCondition[]
}

export type DeviceProfile = {
    MaxStreamingBitrate: number
    DirectPlayProfiles: DirectPlayProfile[]
    TranscodingProfiles: TranscodingProfile[]
    CodecProfiles: CodecProfile[]
    SubtitleProfiles: { Format: string; Method: string }[]
}
