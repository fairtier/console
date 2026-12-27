// Whether this workspace's API serves the audit trail to the caller, asked
// once per session with the smallest read there is (ListAuditEvents records
// no event of its own). Until the answer is in, and when it is "no" (an API
// older than audit.v1, a caller it refuses), the clock buttons that open a
// resource's or a token's activity stay hidden: they would open nothing.
import { computed, ref } from 'vue'
import { auditClient } from '../api'
import { trailShownAfter } from '../lib/audit'

const shown = ref<boolean | null>(null)
let probe: Promise<void> | null = null

export function useAuditTrail() {
    if (!probe) {
        probe = auditClient
            .listAuditEvents({ pageSize: 1 })
            .then(() => {
                shown.value = true
            })
            .catch((err: unknown) => {
                shown.value = trailShownAfter(err)
            })
    }
    return { shown: computed(() => shown.value === true) }
}
