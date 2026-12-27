// A service account's name, checked as workspace-api's AddUser checks it
// (since 0.96.0): a DNS-1123 label. The server also refuses a name whose
// Casdoor application name ("lk-<workspace slug>-<name>") would pass 100
// characters; the Console does not know the slug, so that one stays the
// server's answer.
const label = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/

export function isServiceAccountName(name: string): boolean {
  return label.test(name)
}
