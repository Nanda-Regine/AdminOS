// One-time: create the web-push signing key and store it as the GitHub secret
// VAPID_PRIVATE_JWK (the deploy copies it to the Worker). Prints only the public
// half. Refuses to run twice: a new key would silently cut off every subscribed
// browser. Usage:  node scripts/ops/gen-vapid.mjs
import { spawnSync } from 'node:child_process'
import { webcrypto as c } from 'node:crypto'

const existing = spawnSync('gh', ['secret', 'list'], { encoding: 'utf8' })
if (existing.status !== 0) { console.error('gh is not signed in: run `gh auth login` first.'); process.exit(1) }
if (/^VAPID_PRIVATE_JWK\b/m.test(existing.stdout)) {
  console.error('VAPID_PRIVATE_JWK already exists. Not replacing it (that would unsubscribe every browser).')
  process.exit(1)
}

const pair = await c.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
const jwk = await c.subtle.exportKey('jwk', pair.privateKey)
const set = spawnSync('gh', ['secret', 'set', 'VAPID_PRIVATE_JWK'], { input: JSON.stringify(jwk), encoding: 'utf8' })
if (set.status !== 0) { console.error('Could not store the secret:', set.stderr.trim()); process.exit(1) }
const pub = Buffer.from(await c.subtle.exportKey('raw', pair.publicKey)).toString('base64url')
console.log('Stored VAPID_PRIVATE_JWK in GitHub secrets. Public key (safe to share):', pub)
console.log('Now merge to main so the deploy copies it to the Worker.')
