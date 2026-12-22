// src/plugin/state.ts
const state = {
	pluginSettings: {},
	cachedUserId: void 0,
	cachedBaseUrl: void 0,
	cachedToken: void 0,
	currentItemId: void 0,
	playSessions: /* @__PURE__ */ new Map(),
	kindCache: /* @__PURE__ */ new Map(),
	cachedLibraries: void 0
};
/** Later tasks read `maxQuality` and `reportPlayback` from here. */
function settings() {
	return state.pluginSettings;
}

// src/plugin/api.ts
const NO_SERVER_MESSAGE = "This installation has no valid Jellyfin server. Remove the source, and install it again from the install page.";
/** Reads the `server` value from the install address. The message never shows the address. */
function serverFromSourceUrl(sourceUrl) {
	if (sourceUrl === void 0) throw new ScriptException(NO_SERVER_MESSAGE);
	const hash = sourceUrl.indexOf("#");
	const address = hash === -1 ? sourceUrl : sourceUrl.slice(0, hash);
	const queryStart = address.indexOf("?");
	if (queryStart === -1) throw new ScriptException(NO_SERVER_MESSAGE);
	const query = address.slice(queryStart + 1);
	for (const pair of query.split("&")) {
		const equals = pair.indexOf("=");
		const key = equals === -1 ? pair : pair.slice(0, equals);
		let decodedKey;
		try {
			decodedKey = decodeURIComponent(key);
		} catch {
			continue;
		}
		if (decodedKey !== "server") continue;
		let value;
		try {
			value = decodeURIComponent(equals === -1 ? "" : pair.slice(equals + 1));
		} catch {
			throw new ScriptException(NO_SERVER_MESSAGE);
		}
		const server = value.replace(/\/+$/, "");
		const host = server.slice(8);
		if (!server.toLowerCase().startsWith("https://") || host === "" || host.startsWith("/")) throw new ScriptException(NO_SERVER_MESSAGE);
		return server;
	}
	throw new ScriptException(NO_SERVER_MESSAGE);
}
/** The address of the Jellyfin server. The first call reads it from `plugin.config.sourceUrl`. */
function baseUrl() {
	if (state.cachedBaseUrl === void 0) state.cachedBaseUrl = serverFromSourceUrl(plugin.config.sourceUrl);
	return state.cachedBaseUrl;
}
function api(method, path, query, body) {
	if (!bridge.isLoggedIn()) throw new LoginRequiredException("Sign in to Jellyfin");
	const queryText = Object.entries(query ?? {}).filter(([, value]) => value !== void 0).map(([key, value]) => encodeURIComponent(key) + "=" + encodeURIComponent(String(value))).join("&");
	const url = baseUrl() + path + (queryText === "" ? "" : "?" + queryText);
	const headers = { Accept: "application/json" };
	let response;
	if (method === "GET") response = http.GET(url, headers, true);
	else {
		if (body !== void 0) headers["Content-Type"] = "application/json";
		response = http.POST(url, body === void 0 ? "" : JSON.stringify(body), headers, true);
	}
	const code = response.code;
	if (code === 401) throw new LoginRequiredException("Sign in to Jellyfin");
	if (!response.isOk) throw new ScriptException("Jellyfin request failed: " + method + " " + path + " (" + code + ")");
	if (!response.body) return void 0;
	try {
		return JSON.parse(response.body);
	} catch {
		throw new ScriptException("Jellyfin request failed: " + method + " " + path + " (not JSON)");
	}
}
/** The ID of the signed-in user. The first call asks the server. */
function userId() {
	if (state.cachedUserId === void 0) state.cachedUserId = api("GET", "/Users/Me").Id;
	return state.cachedUserId;
}

// src/plugin/constants.ts
const KIND_BY_TYPE = {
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
	MusicArtist: "c"
};
/** The extra item fields that every list request asks for. */
const FIELDS = "PrimaryImageAspectRatio,Overview,DateCreated,ChildCount,ParentId,RecursiveItemCount";
/** The item type of the videos in a library, by `CollectionType`. */
const CONTENT_TYPES = {
	movies: "Movie",
	tvshows: "Episode",
	music: "Audio"
};
/** The item type of the playlists in a library, by `CollectionType`. */
const PLAYLIST_TYPES = {
	movies: "BoxSet",
	tvshows: "Series",
	music: "MusicAlbum"
};
const LIBRARY_BY_TYPE = {
	Movie: "movies",
	BoxSet: "movies",
	Episode: "tvshows",
	Series: "tvshows",
	Season: "tvshows",
	Audio: "music",
	MusicAlbum: "music",
	MusicArtist: "music"
};
/** The `maxQuality` setting is an index into this list. */
const BITRATES = [
	12e7,
	1e7,
	4e6,
	15e5
];
const TICKS_PER_SECOND = 1e7;
const DIRECT = {
	android: {
		video: {
			Container: "mp4,m4v,mkv,webm",
			VideoCodec: "h264,hevc,vp9,av1",
			AudioCodec: "aac,mp3,opus,flac,ac3,eac3"
		},
		audio: { Container: "mp3,flac,m4a,aac,ogg,opus,wav" }
	},
	desktop: {
		video: {
			Container: "mp4,m4v,webm",
			VideoCodec: "h264,vp9,av1",
			AudioCodec: "aac,mp3,opus,flac"
		},
		audio: { Container: "mp3,flac,m4a,aac,ogg,opus,wav" }
	}
};

// src/plugin/library.ts
/** The query values that every list request shares. The first call can ask the server for the user ID. */
function listQuery() {
	return {
		userId: userId(),
		fields: FIELDS,
		imageTypeLimit: 1,
		enableImageTypes: "Primary,Backdrop,Thumb"
	};
}
/** The libraries of the user that the plugin shows. The first call asks the server. */
function libraries() {
	if (state.cachedLibraries === void 0) {
		const result = api("GET", "/UserViews", { userId: userId() });
		state.cachedLibraries = result.Items.filter((item) => item.CollectionType !== void 0 && Object.prototype.hasOwnProperty.call(CONTENT_TYPES, item.CollectionType));
	}
	return state.cachedLibraries;
}
/** The artists of an /Artists request. A failure that is not a sign-in problem gives none, so the libraries still show. */
function artistsOrEmpty(query) {
	try {
		return api("GET", "/Artists", query).Items;
	} catch (error) {
		if (!(error instanceof ScriptException) || error instanceof LoginRequiredException) throw error;
		log("Jellyfin artist lookup failed: /Artists");
		return [];
	}
}
/** The library of an item: by `ParentId`, then by the type of the item. */
function libraryOf(item) {
	const all = libraries();
	const parent = all.find((library) => library.Id === item.ParentId);
	if (parent !== void 0) return parent;
	const type = item.Type;
	if (type === void 0 || !Object.prototype.hasOwnProperty.call(LIBRARY_BY_TYPE, type)) return void 0;
	return all.find((library) => library.CollectionType === LIBRARY_BY_TYPE[type]);
}
/** The query for a list of items in a library. */
function libraryQuery(library, types, searchTerm, startIndex) {
	return {
		...listQuery(),
		parentId: library.Id,
		recursive: true,
		includeItemTypes: types,
		sortBy: "DateCreated,SortName",
		sortOrder: "Descending",
		searchTerm,
		startIndex,
		limit: 50
	};
}
function isBlank(query) {
	return query === null || query === void 0 || query.trim() === "";
}
/** The query for a search over all libraries. */
function searchQuery(searchTerm, types, startIndex) {
	return {
		...listQuery(),
		searchTerm,
		recursive: true,
		includeItemTypes: types,
		startIndex,
		limit: 50
	};
}

// src/plugin/links.ts
function itemUrl(id, kind) {
	return baseUrl() + "/web/#/details?id=" + encodeURIComponent(id) + "&gj=" + kind;
}
/**
* Reads a Jellyfin web link. Returns null if the link is not a details link of this server.
* It uses plain string work, because the Grayjay runtime may lack the web URL classes.
*/
function parseItemUrl(url) {
	const prefix = baseUrl() + "/web/";
	if (!url.startsWith(prefix)) return null;
	const rest = url.slice(prefix.length);
	const start = rest.startsWith("#/details?") ? 10 : rest.startsWith("#!/details?") ? 11 : -1;
	if (start < 0) return null;
	let id;
	let marker;
	try {
		for (const pair of rest.slice(start).split("&")) {
			const eq = pair.indexOf("=");
			if (eq < 0) continue;
			const key = decodeURIComponent(pair.slice(0, eq));
			const value = decodeURIComponent(pair.slice(eq + 1));
			if (key === "id" && id === void 0) id = value;
			else if (key === "gj" && marker === void 0) marker = value;
		}
	} catch {
		return null;
	}
	if (!id) return null;
	return {
		id,
		kind: marker === "v" || marker === "p" || marker === "c" ? marker : null
	};
}
function kindOf(item) {
	const type = item.Type;
	return type !== void 0 && Object.prototype.hasOwnProperty.call(KIND_BY_TYPE, type) ? KIND_BY_TYPE[type] ?? null : null;
}
/** Asks the server for the kind of an item. Returns undefined if the request fails. */
function serverKind(id) {
	if (state.kindCache.has(id)) return state.kindCache.get(id);
	try {
		let uid;
		try {
			uid = userId();
		} catch {
			uid = void 0;
		}
		const kind = kindOf(api("GET", "/Items/" + encodeURIComponent(id), { userId: uid }));
		state.kindCache.set(id, kind);
		return kind;
	} catch {
		return;
	}
}
/** True if the link points to an item of this kind. `fallback` is the answer if the server cannot tell. */
function linkIs(url, kind, fallback) {
	const link = parseItemUrl(url);
	if (link === null) return false;
	if (link.kind !== null) return link.kind === kind;
	const found = serverKind(link.id);
	return found === void 0 ? fallback : found === kind;
}
/** The item ID of a Jellyfin link. */
function linkId(url) {
	const link = parseItemUrl(url);
	if (link === null) throw new ScriptException("This is not a Jellyfin link");
	return link.id;
}

// src/plugin/mapping.ts
function platformId(id) {
	return new PlatformID("Jellyfin", id, plugin.config.id);
}
/** The address of the best picture of an item, or "" if it has none. */
function imageUrl(item, width) {
	let id;
	let tag;
	if (item.ImageTags?.Primary) {
		id = item.Id;
		tag = item.ImageTags.Primary;
	} else if (item.AlbumPrimaryImageTag && item.AlbumId) {
		id = item.AlbumId;
		tag = item.AlbumPrimaryImageTag;
	} else if (item.SeriesPrimaryImageTag && item.SeriesId) {
		id = item.SeriesId;
		tag = item.SeriesPrimaryImageTag;
	} else if ((item.Type === "Audio" || item.Type === "MusicAlbum") && item.AlbumArtists?.[0]?.Id) return artistImageUrl(item.AlbumArtists[0].Id, width);
	if (id === void 0 || tag === void 0) return "";
	return baseUrl() + "/Items/" + encodeURIComponent(id) + "/Images/Primary?tag=" + encodeURIComponent(tag) + "&fillWidth=" + width + "&quality=90";
}
/**
* The address of a wide picture for a video thumbnail. Grayjay shows a video thumbnail in a wide box and stretches it,
* so a movie poster looks wrong. A primary picture that is wide (an episode still) comes first, then the thumb and
* backdrop pictures of the item and of its parent. Without one of them the address is that of imageUrl.
*/
function videoImageUrl(item, width) {
	const ratio = item.PrimaryImageAspectRatio ?? (item.Type === "Episode" ? 16 / 9 : 0);
	const picture = (id, path, tag) => baseUrl() + "/Items/" + encodeURIComponent(id) + "/Images/" + path + "?tag=" + encodeURIComponent(tag) + "&fillWidth=" + width + "&quality=90";
	if (item.ImageTags?.Primary && ratio >= 1.3) return picture(item.Id, "Primary", item.ImageTags.Primary);
	if (item.ImageTags?.Thumb) return picture(item.Id, "Thumb", item.ImageTags.Thumb);
	if (item.BackdropImageTags?.[0]) return picture(item.Id, "Backdrop/0", item.BackdropImageTags[0]);
	if (item.ParentThumbItemId && item.ParentThumbImageTag) return picture(item.ParentThumbItemId, "Thumb", item.ParentThumbImageTag);
	if (item.ParentBackdropItemId && item.ParentBackdropImageTags?.[0]) return picture(item.ParentBackdropItemId, "Backdrop/0", item.ParentBackdropImageTags[0]);
	return imageUrl(item, width);
}
/** The picture of an artist. A track or album has no tag for it, so the address has no tag value. */
function artistImageUrl(artistId, width) {
	return baseUrl() + "/Items/" + encodeURIComponent(artistId) + "/Images/Primary?fillWidth=" + width + "&quality=90";
}
function twoDigits(n) {
	return n < 10 ? "0" + n : String(n);
}
function titleOf(item) {
	const name = item.Name ?? "";
	if (item.Type !== "Episode") return name;
	const series = item.SeriesName ?? "";
	if (item.ParentIndexNumber === void 0 || item.IndexNumber === void 0) return series + " - " + name;
	return series + " - S" + twoDigits(item.ParentIndexNumber) + "E" + twoDigits(item.IndexNumber) + " - " + name;
}
function authorOf(item, library) {
	if (item.Type === "Audio" || item.Type === "MusicAlbum") {
		const artist = item.AlbumArtists?.[0];
		if (artist?.Id) return new PlatformAuthorLink(platformId(artist.Id), artist.Name ?? "Unknown artist", itemUrl(artist.Id, "c"), artistImageUrl(artist.Id, 100));
		const name = artist?.Name || item.AlbumArtist || "Unknown artist";
		if (library) return new PlatformAuthorLink(platformId(library.Id), name, itemUrl(library.Id, "c"));
		return new PlatformAuthorLink(platformId("jellyfin"), name, baseUrl());
	}
	if (library) return new PlatformAuthorLink(platformId(library.Id), library.Name ?? "Jellyfin", itemUrl(library.Id, "c"), imageUrl(library, 100) || void 0);
	return new PlatformAuthorLink(platformId("jellyfin"), "Jellyfin", baseUrl());
}
/** Unix time of the premiere date, then of the creation date, then 0. */
function datetimeOf(item) {
	for (const text of [item.PremiereDate, item.DateCreated]) {
		if (!text) continue;
		const ms = Date.parse(text);
		if (!isNaN(ms)) return Math.floor(ms / 1e3);
	}
	return 0;
}
function videoFields(item, library) {
	const url = itemUrl(item.Id, "v");
	const thumbnails = [];
	for (const width of [320, 720]) {
		const address = videoImageUrl(item, width);
		if (address !== "") thumbnails.push(new Thumbnail(address, width));
	}
	return {
		id: platformId(item.Id),
		name: titleOf(item),
		thumbnails: new Thumbnails(thumbnails),
		author: authorOf(item, library),
		datetime: datetimeOf(item),
		duration: Math.floor((item.RunTimeTicks ?? 0) / 1e7),
		viewCount: 0,
		url,
		shareUrl: url,
		isLive: false
	};
}
function toVideo(item, library) {
	return new PlatformVideo(videoFields(item, library));
}
/** The overview, then the year, the genres, and the rating, each on its own line. */
function describe(item) {
	const lines = [];
	if (item.ProductionYear !== void 0) lines.push(String(item.ProductionYear));
	if (item.Genres !== void 0 && item.Genres.length > 0) lines.push(item.Genres.join(", "));
	if (item.CommunityRating !== void 0) lines.push(String(item.CommunityRating));
	const facts = lines.join("\n");
	const overview = item.Overview ?? "";
	return overview !== "" && facts !== "" ? overview + "\n\n" + facts : overview + facts;
}
/** The fields that a playlist and its details share. */
function playlistFields(item, library) {
	const picture = imageUrl(item, 320);
	const count = item.Type === "Series" ? item.RecursiveItemCount ?? item.ChildCount : item.ChildCount;
	return {
		id: platformId(item.Id),
		name: item.Name ?? "",
		thumbnails: new Thumbnails(picture === "" ? [] : [new Thumbnail(picture, 320)]),
		author: authorOf(item, library),
		datetime: datetimeOf(item),
		url: itemUrl(item.Id, "p"),
		videoCount: count ?? 0,
		thumbnail: picture
	};
}
function toPlaylist(item, library) {
	return new PlatformPlaylist(playlistFields(item, library));
}
function toChannel(item) {
	const backdrop = item.BackdropImageTags?.[0];
	return new PlatformChannel({
		id: platformId(item.Id),
		name: item.Name ?? "",
		thumbnail: imageUrl(item, 400),
		...backdrop ? { banner: baseUrl() + "/Items/" + encodeURIComponent(item.Id) + "/Images/Backdrop?tag=" + encodeURIComponent(backdrop) + "&fillWidth=1280&quality=90" } : {},
		description: item.Overview ?? "",
		url: itemUrl(item.Id, "c")
	});
}

// src/plugin/pagers.ts
/** The paging state that all item pagers share. `next()` reads one page and moves on only after the fetch works. */
var ItemPaging = class {
	fetchPage;
	mapItem;
	loadedCount = 0;
	constructor(fetchPage, mapItem) {
		this.fetchPage = fetchPage;
		this.mapItem = mapItem;
	}
	next() {
		const page = this.fetchPage(this.loadedCount);
		this.loadedCount += page.Items.length;
		return {
			results: page.Items.map(this.mapItem),
			hasMore: page.Items.length > 0 && this.loadedCount < page.TotalRecordCount
		};
	}
};
/** Each pager loads its first page when it is made. `nextPage` loads the page after it. */
var ItemVideoPager = class extends VideoPager {
	paging;
	constructor(fetchPage, mapItem) {
		super([], false);
		this.paging = new ItemPaging(fetchPage, mapItem);
		this.load();
	}
	load() {
		const page = this.paging.next();
		this.results = page.results;
		this.hasMore = page.hasMore;
	}
	nextPage() {
		this.results = [];
		if (this.hasMore) this.load();
		return this;
	}
};
var ItemPlaylistPager = class extends PlaylistPager {
	paging;
	constructor(fetchPage, mapItem) {
		super([], false);
		this.paging = new ItemPaging(fetchPage, mapItem);
		this.load();
	}
	load() {
		const page = this.paging.next();
		this.results = page.results;
		this.hasMore = page.hasMore;
	}
	nextPage() {
		this.results = [];
		if (this.hasMore) this.load();
		return this;
	}
};

// src/plugin/channels.ts
/** The target of a channel link. A library ID wins. Any other ID is an artist, and then `library` is undefined. */
function channelTarget(url) {
	const id = linkId(url);
	return {
		id,
		library: libraries().find((item) => item.Id === id)
	};
}
/** The query for the tracks of an artist, newest album first and in album order. */
function artistTracksQuery(artistId, searchTerm, startIndex) {
	return {
		...listQuery(),
		artistIds: artistId,
		recursive: true,
		includeItemTypes: "Audio",
		sortBy: "PremiereDate,Album,ParentIndexNumber,IndexNumber",
		sortOrder: "Descending,Ascending,Ascending,Ascending",
		searchTerm,
		startIndex,
		limit: 50
	};
}
/** The query for the albums of an artist, newest first. */
function artistAlbumsQuery(artistId, startIndex) {
	return {
		...listQuery(),
		albumArtistIds: artistId,
		recursive: true,
		includeItemTypes: "MusicAlbum",
		sortBy: "PremiereDate,SortName",
		sortOrder: "Descending",
		startIndex,
		limit: 50
	};
}
/** The channel of a link. A library needs no request. */
function channelOf(url) {
	const target = channelTarget(url);
	return toChannel(target.library ?? api("GET", "/Items/" + encodeURIComponent(target.id), { userId: userId() }));
}
/** The videos of a channel. `searchTerm` undefined lists all of them. */
function channelContents(url, searchTerm) {
	const target = channelTarget(url);
	const library = target.library;
	if (library === void 0) return new ItemVideoPager((startIndex) => api("GET", "/Items", artistTracksQuery(target.id, searchTerm, startIndex)), (item) => toVideo(item, libraryOf(item)));
	const types = CONTENT_TYPES[library.CollectionType ?? ""];
	return new ItemVideoPager((startIndex) => api("GET", "/Items", libraryQuery(library, types, searchTerm, startIndex)), (item) => toVideo(item, library));
}
/** The playlists of a channel: the albums of an artist, or the shows, albums, or collections of a library. */
function channelPlaylists(url) {
	const target = channelTarget(url);
	const library = target.library;
	if (library === void 0) return new ItemPlaylistPager((startIndex) => api("GET", "/Items", artistAlbumsQuery(target.id, startIndex)), (item) => toPlaylist(item, libraryOf(item)));
	const types = PLAYLIST_TYPES[library.CollectionType ?? ""];
	return new ItemPlaylistPager((startIndex) => api("GET", "/Items", libraryQuery(library, types, void 0, startIndex)), (item) => toPlaylist(item, library));
}

// src/plugin/playback.ts
function platformName() {
	return bridge.buildPlatform === "android" ? "android" : "desktop";
}
/**
* A Boolean option. Grayjay sends a boolean, and tests send "true" or "false".
* Any other value, or none, gives the fallback (the default in JellyfinConfig.json).
*/
function booleanSetting(name, fallback) {
	const value = settings()[name];
	if (value === true || value === "true") return true;
	if (value === false || value === "false") return false;
	return fallback;
}
/** A Dropdown option. Grayjay sends the index as a number, and tests send it as text. Other values give undefined. */
function indexSetting(name) {
	const value = settings()[name];
	const index = typeof value === "number" ? value : typeof value === "string" && /^\d+$/.test(value) ? Number(value) : NaN;
	return Number.isInteger(index) ? index : void 0;
}
/** The highest bit rate that the `maxQuality` setting allows. */
function maxBitrate() {
	const index = indexSetting("maxQuality");
	return index !== void 0 && index >= 0 && index < BITRATES.length ? BITRATES[index] ?? BITRATES[0] ?? 0 : BITRATES[0] ?? 0;
}
function deviceProfile(platform, maxBitrate) {
	const direct = DIRECT[platform];
	return {
		MaxStreamingBitrate: maxBitrate,
		DirectPlayProfiles: [{
			Type: "Video",
			...direct.video
		}, {
			Type: "Audio",
			...direct.audio
		}],
		TranscodingProfiles: [{
			Container: "ts",
			Type: "Video",
			VideoCodec: "h264",
			AudioCodec: "aac",
			Protocol: "hls",
			Context: "Streaming",
			MaxAudioChannels: "2",
			MinSegments: "1",
			BreakOnNonKeyFrames: true
		}, {
			Container: "ts",
			Type: "Audio",
			AudioCodec: "aac",
			Protocol: "hls",
			Context: "Streaming",
			MinSegments: "1",
			BreakOnNonKeyFrames: true
		}],
		SubtitleProfiles: [{
			Format: "vtt",
			Method: "External"
		}]
	};
}
/** `direct` false asks the server for a converted stream only, as jellyfin-web does after a player error. */
function fetchPlaybackInfo(itemId, profile, direct = true) {
	return api("POST", "/Items/" + encodeURIComponent(itemId) + "/PlaybackInfo", void 0, {
		UserId: userId(),
		DeviceProfile: profile,
		MaxStreamingBitrate: profile.MaxStreamingBitrate,
		EnableDirectPlay: direct,
		EnableDirectStream: direct,
		EnableTranscoding: true
	});
}
/** The access token. Way B needs it. The first call reads it from a transcoding address of the server. */
function accessToken() {
	if (state.cachedToken !== void 0) return state.cachedToken;
	if (state.currentItemId === void 0) throw new ScriptException("Jellyfin has no item to read an access token from");
	const profile = {
		...deviceProfile(platformName(), maxBitrate()),
		DirectPlayProfiles: []
	};
	const info = fetchPlaybackInfo(state.currentItemId, profile);
	for (const media of info.MediaSources ?? []) {
		const found = /[?&]ApiKey=([^&]+)/.exec(media.TranscodingUrl ?? "");
		if (found?.[1] !== void 0) {
			state.cachedToken = decodeURIComponent(found[1]);
			return state.cachedToken;
		}
	}
	throw new ScriptException("Jellyfin gave no access token");
}
/** The address without the `ApiKey` and `api_key` query values. It uses plain string work. */
function withoutToken(url) {
	const mark = url.indexOf("?");
	if (mark < 0) return url;
	const kept = url.slice(mark + 1).split("&").filter((pair) => {
		const key = pair.split("=")[0]?.toLowerCase() ?? "";
		return pair !== "" && key !== "apikey" && key !== "api_key";
	});
	return url.slice(0, mark) + (kept.length === 0 ? "" : "?" + kept.join("&"));
}
/** Way A: the login client signs in, so the address must not carry the token. Way B: the address carries the token. */
function streamAuthFor(way, url) {
	if (way === "A") return {
		url: withoutToken(url),
		requestModifier: { options: { applyAuthClient: http.getDefaultClient(true).clientId ?? "" } }
	};
	if (/[?&]ApiKey=/.test(url)) return { url };
	return { url: url + (url.includes("?") ? "&" : "?") + "ApiKey=" + encodeURIComponent(accessToken()) };
}
/** Adds the sign-in to the address of a stream. */
function streamAuth(url) {
	return streamAuthFor("A", url);
}
/** The request modifier field of a source definition. It is absent if the address carries the sign-in. */
function modifierOf(auth) {
	return auth.requestModifier === void 0 ? {} : { requestModifier: auth.requestModifier };
}

// src/plugin/sources.ts
/** The MIME type of a container, as `getMimeType` in jellyfin-web does it. A comma list uses its first entry. */
function mimeType(type, container) {
	const first = (container ?? "").split(",")[0]?.trim().toLowerCase() ?? "";
	const special = type === "audio" ? {
		opus: "audio/ogg",
		webma: "audio/webm",
		m4a: "audio/mp4"
	} : {
		mkv: "video/x-matroska",
		m4v: "video/mp4",
		mov: "video/quicktime",
		mpg: "video/mpeg",
		flv: "video/x-flv"
	};
	return Object.prototype.hasOwnProperty.call(special, first) ? special[first] ?? "" : type + "/" + first;
}
function durationOf(item, media) {
	return Math.floor((media.RunTimeTicks ?? item.RunTimeTicks ?? 0) / TICKS_PER_SECOND);
}
/** The HLS source of a transcoding address. */
function hlsSource(item, media, transcodingUrl) {
	const auth = streamAuth(baseUrl() + transcodingUrl);
	const def = {
		name: "Converted",
		duration: durationOf(item, media),
		url: auth.url,
		...modifierOf(auth)
	};
	return new HLSSource(def);
}
/**
* A video with a direct source and no transcoding address gets a converted source too, in case the device cannot decode the file.
* One more PlaybackInfo request asks for it. A failure gives no extra source. The play session of the first reply stays.
*/
function convertedSources(item, info, profile) {
	const media = info.MediaSources ?? [];
	if (!media.some((m) => m.SupportsDirectPlay || m.SupportsDirectStream) || media.some((m) => m.TranscodingUrl)) return [];
	try {
		const result = [];
		for (const converted of fetchPlaybackInfo(item.Id, profile, false).MediaSources ?? []) if (converted.TranscodingUrl) result.push(hlsSource(item, converted, converted.TranscodingUrl));
		return result;
	} catch {
		log("Jellyfin converted source failed: /PlaybackInfo");
		return [];
	}
}
/** The sources of one media source: a direct one if the server allows it, and an HLS one if it has a transcoding address. */
function sourcesOfMedia(item, media) {
	const isTrack = item.Type === "Audio";
	const streams = media.MediaStreams ?? [];
	const videoStream = streams.find((stream) => stream.Type === "Video");
	const audioStream = streams.find((stream) => stream.Type === "Audio");
	const duration = durationOf(item, media);
	const result = [];
	if (media.SupportsDirectPlay || media.SupportsDirectStream) {
		const address = baseUrl() + (isTrack ? "/Audio/" : "/Videos/") + encodeURIComponent(item.Id) + "/stream." + (media.Container ?? "") + "?Static=true&mediaSourceId=" + encodeURIComponent(media.Id) + (media.ETag ? "&Tag=" + encodeURIComponent(media.ETag) : "");
		const auth = streamAuth(address);
		const label = media.Name || media.Container || item.Name;
		const name = label ? label + " (direct)" : "Direct";
		if (isTrack) {
			const def = {
				name,
				bitrate: media.Bitrate ?? audioStream?.BitRate ?? 0,
				container: mimeType("audio", media.Container),
				codec: audioStream?.Codec ?? "",
				duration,
				url: auth.url,
				language: Language.UNKNOWN,
				...modifierOf(auth)
			};
			result.push(new AudioUrlSource(def));
		} else {
			const def = {
				width: videoStream?.Width ?? 0,
				height: videoStream?.Height ?? 0,
				container: mimeType("video", media.Container),
				codec: videoStream?.Codec ?? "",
				name,
				bitrate: media.Bitrate ?? videoStream?.BitRate ?? 0,
				duration,
				url: auth.url,
				...modifierOf(auth)
			};
			const direct = new VideoUrlSource(def);
			direct.priority = true;
			result.push(direct);
		}
	}
	if (media.TranscodingUrl) result.push(hlsSource(item, media, media.TranscodingUrl));
	return result;
}
function buildSources(item, info) {
	const built = {
		video: [],
		audio: []
	};
	for (const media of info.MediaSources ?? []) for (const found of sourcesOfMedia(item, media)) if (item.Type === "Audio") built.audio.push(found);
	else built.video.push(found);
	return built;
}
/**
* The name of a subtitle track. jellyfin-web shows `DisplayTitle`, but without a language the server starts it with "Undefined".
* Then the name is the title, else the codec, else the track number.
*/
function subtitleName(stream) {
	const language = (stream.Language ?? "").toLowerCase();
	if (language !== "" && language !== "und") return stream.DisplayTitle || "Subtitles " + stream.Index;
	return stream.Title || (stream.Codec ?? "").toUpperCase() || "Subtitles " + stream.Index;
}
/** The text subtitles of a media source. Picture subtitles cannot be converted, so the list leaves them out. */
function subtitlesOf(item, media) {
	const result = [];
	for (const stream of media.MediaStreams ?? []) {
		if (stream.Type !== "Subtitle" || stream.IsTextSubtitleStream !== true || stream.Index === void 0) continue;
		const address = baseUrl() + "/Videos/" + encodeURIComponent(item.Id) + "/" + encodeURIComponent(media.Id) + "/Subtitles/" + stream.Index + "/Stream.vtt";
		result.push({
			name: subtitleName(stream),
			url: address,
			format: "text/vtt",
			getSubtitles: () => {
				const response = http.GET(streamAuth(address).url, {}, true);
				if (!response.isOk) throw new ScriptException("Jellyfin could not load the subtitles (" + response.code + ")");
				return response.body;
			}
		});
	}
	return result;
}

// src/plugin/details.ts
/** The details of a video link. It keeps the play session for the tracker. */
function contentDetails(url) {
	const item = api("GET", "/Items/" + encodeURIComponent(linkId(url)), { userId: userId() });
	if (kindOf(item) !== "v") throw new ScriptException("This Jellyfin item is not a video");
	state.currentItemId = item.Id;
	const profile = deviceProfile(platformName(), maxBitrate());
	const info = fetchPlaybackInfo(item.Id, profile);
	const sources = buildSources(item, info);
	if (item.Type !== "Audio") sources.video.push(...convertedSources(item, info, profile));
	if (sources.video.length === 0 && sources.audio.length === 0) throw new UnavailableException("Jellyfin cannot play this item");
	const chosen = (info.MediaSources ?? []).find((media) => sourcesOfMedia(item, media).length > 0);
	if (chosen !== void 0) state.playSessions.set(item.Id, {
		mediaSourceId: chosen.Id,
		playSessionId: info.PlaySessionId ?? "",
		playMethod: chosen.SupportsDirectPlay ? "DirectPlay" : chosen.SupportsDirectStream ? "DirectStream" : "Transcode"
	});
	return new PlatformVideoDetails({
		...videoFields(item, libraryOf(item)),
		description: describe(item),
		video: item.Type === "Audio" ? new UnMuxVideoSourceDescriptor([], sources.audio) : new VideoSourceDescriptor(sources.video),
		rating: new RatingLikes(0),
		subtitles: chosen === void 0 ? [] : subtitlesOf(item, chosen),
		getContentRecommendations: () => similarPager(item)
	});
}
/** The chapters of a video link. The last chapter ends at the duration. */
function contentChapters(url) {
	const item = api("GET", "/Items/" + encodeURIComponent(linkId(url)), {
		userId: userId(),
		fields: "Chapters"
	});
	const chapters = item.Chapters ?? [];
	const duration = (item.RunTimeTicks ?? 0) / TICKS_PER_SECOND;
	return chapters.map((chapter, index) => {
		const next = chapters[index + 1];
		return {
			name: chapter.Name ?? "",
			timeStart: (chapter.StartPositionTicks ?? 0) / TICKS_PER_SECOND,
			timeEnd: next === void 0 ? duration : (next.StartPositionTicks ?? 0) / TICKS_PER_SECOND,
			type: Type.Chapter.NORMAL
		};
	});
}
/** The items to play after the item of a link. */
function contentRecommendations(url) {
	return similarPager(api("GET", "/Items/" + encodeURIComponent(linkId(url)), { userId: userId() }));
}
/** The items to play after an item. A track gets an instant mix, other items get similar items. The server gives one page. */
function similarPager(item) {
	const path = "/Items/" + encodeURIComponent(item.Id) + (item.Type === "Audio" ? "/InstantMix" : "/Similar");
	return new ItemVideoPager(() => {
		const items = api("GET", path, {
			...listQuery(),
			limit: 24
		}).Items.filter((other) => other.Id !== item.Id);
		return {
			Items: items,
			TotalRecordCount: items.length
		};
	}, (similar) => toVideo(similar, libraryOf(similar)));
}

// src/plugin/home.ts
/** The home feed. A failed section stays empty, but a sign-in problem reaches Grayjay. */
function homeFeed() {
	const sections = [];
	const section = (path, read) => {
		try {
			sections.push(read());
		} catch (error) {
			if (!(error instanceof ScriptException) || error instanceof LoginRequiredException) throw error;
			log("Jellyfin home section failed: " + path);
			sections.push([]);
		}
	};
	const resume = (mediaTypes) => () => api("GET", "/UserItems/Resume", {
		...listQuery(),
		mediaTypes,
		limit: 24
	}).Items;
	section("/UserItems/Resume", resume("Video"));
	section("/UserItems/Resume", resume("Audio"));
	section("/Shows/NextUp", () => api("GET", "/Shows/NextUp", {
		...listQuery(),
		limit: 24
	}).Items);
	let found;
	section("/UserViews", () => {
		found = libraries();
		return [];
	});
	for (const library of found ?? []) if (library.CollectionType === "music") section("/Items", () => firstTrackPerAlbum(api("GET", "/Items", {
		...listQuery(),
		parentId: library.Id,
		includeItemTypes: "Audio",
		recursive: true,
		sortBy: "DateCreated,ParentIndexNumber,IndexNumber",
		sortOrder: "Descending,Ascending,Ascending",
		limit: 200
	}).Items, 16));
	else section("/Items/Latest", () => api("GET", "/Items/Latest", {
		...listQuery(),
		parentId: library.Id,
		limit: 16,
		groupItems: false
	}));
	return new ContentPager(mergeHome(sections).map((item) => toVideo(item, found === void 0 ? void 0 : libraryOf(item))), false);
}
/** Joins the home sections in order. An item shows one time, and only videos stay. */
function mergeHome(sections) {
	const seen = /* @__PURE__ */ new Set();
	const merged = [];
	for (const items of sections) for (const item of items) {
		if (kindOf(item) !== "v" || seen.has(item.Id)) continue;
		seen.add(item.Id);
		merged.push(item);
	}
	return merged;
}
/** The first track of each album, in the given order, up to `limit` tracks. */
function firstTrackPerAlbum(tracks, limit) {
	const seen = /* @__PURE__ */ new Set();
	const result = [];
	for (const track of tracks) {
		if (result.length >= limit) break;
		const album = track.AlbumId ?? track.Id;
		if (seen.has(album)) continue;
		seen.add(album);
		result.push(track);
	}
	return result;
}

// src/plugin/playlists.ts
/** One page of the items in a playlist. The request depends on the type of the playlist. */
function playlistItems(item, startIndex) {
	const paging = {
		...listQuery(),
		startIndex,
		limit: 50
	};
	const id = encodeURIComponent(item.Id);
	switch (item.Type) {
		case "Series": return api("GET", "/Shows/" + id + "/Episodes", paging);
		case "Season":
			if (!item.SeriesId) throw new ScriptException("This Jellyfin season has no show");
			return api("GET", "/Shows/" + encodeURIComponent(item.SeriesId) + "/Episodes", {
				...paging,
				seasonId: item.Id
			});
		case "Playlist": return api("GET", "/Playlists/" + id + "/Items", paging);
		default: return api("GET", "/Items", {
			...paging,
			parentId: item.Id,
			sortBy: "ParentIndexNumber,IndexNumber,SortName"
		});
	}
}
/** The details of a playlist link, with a pager of its items. */
function playlistDetails(url) {
	const item = api("GET", "/Items/" + encodeURIComponent(linkId(url)), { userId: userId() });
	if (kindOf(item) !== "p") throw new ScriptException("This Jellyfin item is not a playlist");
	return new PlatformPlaylistDetails({
		...playlistFields(item, libraryOf(item)),
		contents: new ItemVideoPager((startIndex) => playlistItems(item, startIndex), (child) => toVideo(child, libraryOf(child)))
	});
}
/** The links of all Jellyfin playlists of the user. It reads all pages. */
function userPlaylists() {
	const urls = [];
	for (let startIndex = 0;;) {
		const result = api("GET", "/Items", {
			userId: userId(),
			includeItemTypes: "Playlist",
			recursive: true,
			startIndex,
			limit: 50
		});
		for (const item of result.Items) urls.push(itemUrl(item.Id, "p"));
		startIndex += result.Items.length;
		if (result.Items.length === 0 || startIndex >= result.TotalRecordCount) return urls;
	}
}

// src/plugin/tracker.ts
/** Tells the server how far the user is in an item, so Continue Watching works. */
var JellyfinPlaybackTracker = class extends PlaybackTracker {
	itemId;
	session;
	lastSeconds = 0;
	/** Without `playSessionId`, the reports leave out the `PlaySessionId` field. */
	constructor(itemId, session) {
		super(1e4);
		this.itemId = itemId;
		this.session = session;
	}
	onInit(seconds) {
		this.lastSeconds = seconds;
		this.report("/Sessions/Playing", seconds, {});
	}
	onProgress(seconds, isPlaying) {
		this.lastSeconds = seconds;
		this.report("/Sessions/Playing/Progress", seconds, {
			IsPaused: !isPlaying,
			EventName: isPlaying ? "timeupdate" : "pause"
		});
	}
	onConcluded() {
		this.report("/Sessions/Playing/Stopped", this.lastSeconds, {});
	}
	/** A failed report must not stop playback, so it only logs the path. */
	report(path, seconds, extra) {
		try {
			api("POST", path, void 0, {
				ItemId: this.itemId,
				MediaSourceId: this.session.mediaSourceId,
				...this.session.playSessionId === void 0 ? {} : { PlaySessionId: this.session.playSessionId },
				PlayMethod: this.session.playMethod,
				PositionTicks: Math.round(seconds * 1e7),
				CanSeek: true,
				...extra
			});
		} catch {
			log("Jellyfin progress report failed: " + path);
		}
	}
};
/** The tracker of a video link, or null if the setting is off, the user is signed out, or the link is not a video. */
function playbackTrackerFor(url) {
	if (!booleanSetting("reportPlayback", true) || !bridge.isLoggedIn()) return null;
	const link = parseItemUrl(url);
	if (link === null) return null;
	const session = state.playSessions.get(link.id);
	if (session !== void 0) return new JellyfinPlaybackTracker(link.id, session);
	if (!linkIs(url, "v", true)) return null;
	return new JellyfinPlaybackTracker(link.id, {
		mediaSourceId: link.id,
		playMethod: "DirectPlay"
	});
}

// src/JellyfinScript.ts
source.enable = function(_config, settings, savedState) {
	state.pluginSettings = settings ?? {};
	if (typeof savedState !== "string") return;
	try {
		const saved = JSON.parse(savedState);
		const id = saved?.userId;
		if (typeof id === "string" && id !== "") state.cachedUserId = id;
		const token = saved?.accessToken;
		if (typeof token === "string" && token !== "") state.cachedToken = token;
	} catch {}
};
source.saveState = function() {
	return JSON.stringify({
		userId: state.cachedUserId,
		accessToken: state.cachedToken
	});
};
source.isContentDetailsUrl = function(url) {
	return linkIs(url, "v", true);
};
source.isPlaylistUrl = function(url) {
	return linkIs(url, "p", false);
};
source.isChannelUrl = function(url) {
	return linkIs(url, "c", false);
};
source.getChannel = function(url) {
	return channelOf(url);
};
source.getChannelContents = function(url) {
	return channelContents(url, void 0);
};
source.searchChannelContents = function(url, query) {
	return channelContents(url, query);
};
source.getHome = function() {
	return homeFeed();
};
source.getChannelCapabilities = function() {
	return new ResultCapabilities([Type.Feed.Videos], [Type.Order.Chronological], []);
};
source.getChannelPlaylists = function(url) {
	return channelPlaylists(url);
};
source.getPlaylist = function(url) {
	return playlistDetails(url);
};
source.getContentDetails = function(url) {
	return contentDetails(url);
};
source.getContentChapters = function(url) {
	return contentChapters(url);
};
source.getContentRecommendations = function(url) {
	return contentRecommendations(url);
};
source.getSearchCapabilities = function() {
	return new ResultCapabilities([Type.Feed.Mixed], [], []);
};
source.search = function(query) {
	if (isBlank(query)) return new VideoPager([], false);
	return new ItemVideoPager((startIndex) => api("GET", "/Items", searchQuery(query, "Movie,Episode,MusicVideo,Audio", startIndex)), (item) => toVideo(item, libraryOf(item)));
};
source.searchPlaylists = function(query) {
	if (isBlank(query)) return new PlaylistPager([], false);
	return new ItemPlaylistPager((startIndex) => api("GET", "/Items", searchQuery(query, "Series,MusicAlbum,Playlist,BoxSet", startIndex)), (item) => toPlaylist(item, libraryOf(item)));
};
source.searchChannels = function(query) {
	if (isBlank(query)) return new ChannelPager([], false);
	const needle = query.trim().toLowerCase();
	const matches = libraries().filter((library) => (library.Name ?? "").toLowerCase().includes(needle));
	const artists = artistsOrEmpty({
		searchTerm: query,
		userId: userId(),
		limit: 50
	});
	return new ChannelPager([...matches, ...artists].map(toChannel), false);
};
source.searchSuggestions = function(query) {
	if (isBlank(query)) return [];
	const hints = api("GET", "/Search/Hints", {
		searchTerm: query,
		userId: userId(),
		limit: 10
	});
	const names = [];
	for (const hint of hints.SearchHints ?? []) if (hint.Name && !names.includes(hint.Name)) names.push(hint.Name);
	return names;
};
source.getUserSubscriptions = function() {
	const favorites = artistsOrEmpty({
		isFavorite: true,
		userId: userId()
	});
	return [...libraries(), ...favorites].map((item) => itemUrl(item.Id, "c"));
};
source.getUserPlaylists = function() {
	return userPlaylists();
};
source.getPlaybackTracker = function(url) {
	return playbackTrackerFor(url);
};
