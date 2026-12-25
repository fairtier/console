import { defineStore } from 'pinia'
import { ref } from 'vue'
import { ConnectError, Code } from '@connectrpc/connect'
import { connectionClient } from '../api'
import { versionConflict } from '../api/errors'
import type { Connection } from '../api'

// Workspace-level Connections ("connect Google once"): the entity pipelines
// reference instead of embedding a refresh token, and the source of the live
// tokens the box query engine uses for federated queries. One shared store so
// the Integrations card and the pipeline wizard's connection picker see the
// same list without each doing its own RPC.
//
// NOT related to stores/workspace.ts's `connectionDetails`, which are the
// Lakekeeper/DuckFlight endpoint details shown on the Catalog page.
export const useConnectionsStore = defineStore('connections', () => {
  const connections = ref<Connection[]>([])
  const loading = ref(false)
  // 'unknown' until the first probe; 'unavailable' when the workspace plane
  // serving this Console does not mount the service (an older box).
  const availability = ref<'unknown' | 'unavailable' | 'ready'>('unknown')
  let loadedOnce = false

  async function load(force = false): Promise<void> {
    if (loading.value || (loadedOnce && !force)) return
    loading.value = true
    try {
      const resp = await connectionClient.listConnections({})
      connections.value = resp.connections
      availability.value = 'ready'
      loadedOnce = true
    } catch (err) {
      if (err instanceof ConnectError && err.code === Code.Unimplemented) {
        availability.value = 'unavailable'
        loadedOnce = true
        return
      }
      throw err
    } finally {
      loading.value = false
    }
  }

  /**
   * Redeems a Google consent grant into a workspace connection. Both names
   * are optional: the display name defaults to the account's email, the slug
   * (the name pipeline files use, fixed once created) derives from it. `name`
   * carries the display name for a workspace plane that predates display_name.
   */
  async function createFromGoogleGrant(grantId: string, names: ConnectionNames = {}): Promise<Connection> {
    const displayName = names.displayName?.trim() ?? ''
    const resp = await connectionClient.createConnection({
      name: displayName,
      displayName,
      slug: names.slug?.trim() ?? '',
      source: { case: 'googleGrantId', value: grantId },
    })
    await load(true)
    return resp.connection!
  }

  // A write refused because the connection changed meanwhile: list it as it
  // is now, so the next try is made against that, then fail as before.
  async function reloadOnConflict(err: unknown): Promise<never> {
    if (versionConflict(err)) await load(true).catch(() => {})
    throw err
  }

  /**
   * Renames a connection. Only the display name changes; the slug is sent as
   * a precondition, so a stale form cannot rename another one.
   */
  async function rename(c: Connection, displayName: string): Promise<Connection> {
    const resp = await connectionClient.updateConnection({ id: c.id, displayName: displayName.trim(), slug: c.slug, expectedVersion: c.version }).catch(reloadOnConflict)
    await load(true)
    return resp.connection!
  }

  /** Removes a connection, refused if it changed since c was read. */
  async function remove(c: Connection): Promise<void> {
    await connectionClient.deleteConnection({ id: c.id, expectedVersion: c.version }).catch(reloadOnConflict)
    await load(true)
  }

  function googleConnections(): Connection[] {
    return connections.value.filter((c) => c.type === 'google')
  }

  return { connections, loading, availability, load, createFromGoogleGrant, rename, remove, googleConnections }
})

export interface ConnectionNames {
  displayName?: string
  slug?: string
}

/** What a person sees: the display name, else (an older plane) the name. */
export function connectionLabel(c: Pick<Connection, 'displayName' | 'name'>): string {
  return c.displayName || c.name
}
