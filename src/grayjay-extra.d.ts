// Grayjay declarations that the @types/grayjay-source package lacks.
// The package types are type aliases and fixed property types, so they cannot
// be merged. The script uses these types with a cast instead.
// Type.Chapter.NORMAL is already in the package, so it is not declared here.

type JellyfinChapter = { name: string; timeStart: number; timeEnd: number; type: number }

/** `source` with the functions that the package lacks. */
type JellyfinSource = typeof source & {
    getContentChapters?: (url: string) => JellyfinChapter[]
    getUserHistory?: () => VideoPager
}

/** A video definition with the watch progress: a position in seconds and a Unix time. */
type JellyfinHistoryVideoDef = IPlatformVideoDef & { readonly playbackTime: number; readonly playbackDate?: number }

/** An audio source definition whose request modifier can use the login client. */
type JellyfinAudioUrlSourceDef = Omit<IAudioUrlSourceDef, "requestModifier"> & {
    readonly requestModifier?: {
        readonly headers?: HTTPHeaders
        readonly options?: { readonly applyAuthClient?: string }
    }
}

/** The request modifier of a source that uses the login client. */
type JellyfinRequestModifier = { readonly options: { readonly applyAuthClient: string } }

/** A video source definition whose request modifier can use the login client. */
type JellyfinVideoUrlSourceDef = Omit<IVideoUrlSourceDef, "requestModifier"> & { readonly requestModifier?: JellyfinRequestModifier }

/** An HLS source definition whose request modifier can use the login client. */
type JellyfinHLSSourceDef = Omit<IHLSSourceDef, "requestModifier"> & { readonly requestModifier?: JellyfinRequestModifier }
