// One paged read of the audit trail (audit.v1 ListAuditEvents), for the
// Activity page and for the Activity sections beside a resource or a token.
//
// Only the newest read lands: changing the filter while a page is in flight
// must not show the old filter's events. The outcome filter is applied here,
// to the pages read (the RPC has no outcome field): with one set, a step
// reads on until it has `want` matches, the trail ends, or `maxPages` pages
// were read, so one click never walks the whole trail. A `keep` predicate
// reads the same way.
import { ref, shallowRef } from 'vue'
import { auditClient } from '../api'
import type { AuditEvent } from '../api/gen/audit_pb.js'
import { matchesOutcome, refusalOf, type ListFilter, type Refusal } from '../lib/audit'

export interface AuditRead {
    filter: ListFilter
    outcome?: string
    /**
     * Keep only the events this says to, applied to the pages read like the
     * outcome (the Activity section's own resource: lib/audit sameResource).
     */
    keep?: (e: AuditEvent) => boolean
}

export function useAuditEvents(opts: { pageSize: number; maxPages?: number }) {
    const events = shallowRef<AuditEvent[]>([])
    const nextPageToken = ref('')
    const loading = ref(false)
    const loadingMore = ref(false)
    const refusal = ref<Refusal | null>(null)
    const loaded = ref(false)
    // A next page that could not be read: what is shown stays.
    const moreFailed = ref(false)

    let seq = 0
    let current: AuditRead | null = null

    async function readPages(read: AuditRead, token: string, mySeq: number): Promise<void> {
        const want = opts.pageSize
        const maxPages = read.outcome || read.keep ? (opts.maxPages ?? 5) : 1
        const keep = read.keep ?? (() => true)
        const found: AuditEvent[] = []
        let next = token
        for (let page = 0; page < maxPages; page++) {
            const resp = await auditClient.listAuditEvents({ ...read.filter, pageSize: opts.pageSize, pageToken: next })
            if (mySeq !== seq) return
            found.push(...resp.events.filter((e) => matchesOutcome(e.outcome, read.outcome ?? '') && keep(e)))
            next = resp.nextPageToken
            if (!next || found.length >= want) break
        }
        events.value = token ? [...events.value, ...found] : found
        nextPageToken.value = next
    }

    /** Reads the first page for a filter, replacing what is shown. */
    async function load(read: AuditRead): Promise<void> {
        const mySeq = ++seq
        current = read
        loading.value = true
        // The old filter's cursor must not page the new one.
        nextPageToken.value = ''
        refusal.value = null
        moreFailed.value = false
        try {
            await readPages(read, '', mySeq)
            if (mySeq === seq) loaded.value = true
        } catch (err) {
            if (mySeq !== seq) return
            events.value = []
            nextPageToken.value = ''
            refusal.value = refusalOf(err)
        } finally {
            if (mySeq === seq) loading.value = false
        }
    }

    /** Reads the next page of the current filter, appending it. */
    async function loadMore(): Promise<void> {
        if (!current || !nextPageToken.value || loadingMore.value || loading.value) return
        const mySeq = seq
        loadingMore.value = true
        moreFailed.value = false
        try {
            await readPages(current, nextPageToken.value, mySeq)
        } catch {
            if (mySeq === seq) moreFailed.value = true
        } finally {
            loadingMore.value = false
        }
    }

    return { events, nextPageToken, loading, loadingMore, refusal, loaded, moreFailed, load, loadMore }
}
