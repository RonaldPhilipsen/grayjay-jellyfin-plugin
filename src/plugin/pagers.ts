// The pagers that read a list of items one page at a time.
// The classes extend Grayjay globals, so the globals must exist when this module loads.

import type { BaseItem, ItemsResult } from "../types.ts"

/** The paging state that all item pagers share. `next()` reads one page and moves on only after the fetch works. */
export class ItemPaging<T> {
    private readonly fetchPage: (startIndex: number) => ItemsResult
    private readonly mapItem: (item: BaseItem) => T
    private loadedCount = 0

    constructor(fetchPage: (startIndex: number) => ItemsResult, mapItem: (item: BaseItem) => T) {
        this.fetchPage = fetchPage
        this.mapItem = mapItem
    }

    next(): { results: T[]; hasMore: boolean } {
        const page = this.fetchPage(this.loadedCount)
        this.loadedCount += page.Items.length
        // An empty page ends the paging, even if the total says otherwise.
        return { results: page.Items.map(this.mapItem), hasMore: page.Items.length > 0 && this.loadedCount < page.TotalRecordCount }
    }
}

/** Each pager loads its first page when it is made. `nextPage` loads the page after it. */
export class ItemVideoPager extends VideoPager {
    private readonly paging: ItemPaging<PlatformVideo>

    constructor(fetchPage: (startIndex: number) => ItemsResult, mapItem: (item: BaseItem) => PlatformVideo) {
        super([], false)
        this.paging = new ItemPaging(fetchPage, mapItem)
        this.load()
    }

    private load(): void {
        const page = this.paging.next()
        this.results = page.results
        this.hasMore = page.hasMore
    }

    override nextPage(): this {
        this.results = []
        if (this.hasMore) this.load()
        return this
    }
}

export class ItemPlaylistPager extends PlaylistPager {
    private readonly paging: ItemPaging<PlatformPlaylist>

    constructor(fetchPage: (startIndex: number) => ItemsResult, mapItem: (item: BaseItem) => PlatformPlaylist) {
        super([], false)
        this.paging = new ItemPaging(fetchPage, mapItem)
        this.load()
    }

    private load(): void {
        const page = this.paging.next()
        this.results = page.results
        this.hasMore = page.hasMore
    }

    override nextPage(): this {
        this.results = []
        if (this.hasMore) this.load()
        return this
    }
}
