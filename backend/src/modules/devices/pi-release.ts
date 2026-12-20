import { createHash, verify } from 'node:crypto'
import { mkdir, readFile, writeFile, rename } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'

export const piVersion = z.string().regex(/^\d{1,6}\.\d{1,6}\.\d{1,6}$/)
const manifestSchema = z.object({
  version: piVersion, target: z.literal('linux-arm64'), commit: z.string().regex(/^[a-f0-9]{40}$/),
  bytes: z.number().int().min(1).max(64 * 1024 * 1024), sha256: z.string().regex(/^[a-f0-9]{64}$/),
})
const releaseSchema = z.array(z.object({
  draft: z.boolean(), prerelease: z.boolean(), tag_name: z.string(), body: z.string().nullable(),
  assets: z.array(z.object({ id: z.number().int().positive(), name: z.string() })),
}))
interface Release {
  manifest: z.infer<typeof manifestSchema>;
  manifest64: string;
  signature: string;
  notes: string;
  assetId: number;
}

let releases = new Map<string, Release>()
const staging = new Map<string, Promise<string>>()
export const getPiRelease = (version: string) => releases.get(version)
export const listPiReleases = () => [...releases.values()].map(r => ({ ...r.manifest, notes: r.notes }))

function repo() {
  const value = process.env.PI_RELEASE_REPO || ''
  if (!/^[\w.-]+\/[\w.-]+$/.test(value)) throw new Error('PI_RELEASE_REPO is missing or invalid')
  return value
}

async function github(path: string, binary = false) {
  const token = process.env.PI_RELEASE_GITHUB_TOKEN
  const response = await fetch(`https://api.github.com/repos/${repo()}/${path}`, {
    headers: {
      Accept: binary ? 'application/octet-stream' : 'application/vnd.github+json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    signal: AbortSignal.timeout(30000),
  })
  if (response.status === 401) throw new Error('GitHub rejected PI_RELEASE_GITHUB_TOKEN (HTTP 401)')
  if (!response.ok) throw new Error(`GitHub release request failed (${response.status})`)
  return response
}

async function bounded(response: Response, limit: number) {
  if (!response.body) throw new Error('Missing response body')
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  try {
    for (;;) {
      const next = await reader.read()
      if (next.done) break
      size += next.value.byteLength
      if (size > limit) throw new Error('Release asset exceeds declared size')
      chunks.push(next.value)
    }
    return Buffer.concat(chunks)
  } finally {
    await reader.cancel().catch(() => {})
  }
}

async function sync() {
  const key = process.env.PI_RELEASE_PUBLIC_KEY?.replace(/\\n/g, '\n')
  if (!key || !process.env.PI_RELEASE_REPO) return
  const list = releaseSchema.parse(await (await github('releases?per_page=25')).json())
  const next = new Map(releases)
  for (const item of list) {
    const version = piVersion.safeParse(item.tag_name.slice(4))
    if (item.draft || item.prerelease || !item.tag_name.startsWith('pi-v') || !version.success || next.has(version.data)) continue
    const manifestFile = item.assets.find(a => a.name === 'manifest.json')
    const signatureFile = item.assets.find(a => a.name === 'manifest.sig')
    const bundle = item.assets.find(a => a.name === 'smartface-pi.tar.gz')
    if (!manifestFile || !signatureFile || !bundle) continue
    try {
      const manifest = await bounded(await github(`releases/assets/${manifestFile.id}`, true), 4096)
      const signature = await bounded(await github(`releases/assets/${signatureFile.id}`, true), 256)
      if (!verify(null, manifest, key, signature)) continue
      const data = manifestSchema.parse(JSON.parse(manifest.toString()))
      if (data.version !== version.data) continue
      const release = { manifest: data, manifest64: manifest.toString('base64'),
        signature: signature.toString('base64'), notes: (item.body || '').slice(0, 4000), assetId: bundle.id }
      await getPiBundle(release)
      next.set(data.version, release)
    } catch {
      console.warn('[pi-release] Ignored invalid release', item.tag_name)
    }
  }
  releases = next
}

export function startPiReleaseSync() {
  let running = false
  const run = async () => {
    if (running) return
    running = true
    try {
      await sync()
    } catch (error) {
      console.warn('[pi-release] Sync failed:', error instanceof Error ? error.message : 'Unknown error')
    } finally {
      running = false
    }
  }
  setInterval(() => void run(), 120000).unref()
  void run()
}

export async function getPiBundle(release: Release) {
  const { manifest } = release
  const existing = staging.get(manifest.sha256)
  if (existing) return existing
  const task = (async () => {
    const dir = process.env.PI_RELEASE_CACHE_DIR || '.pi-release-cache'
    await mkdir(dir, { recursive: true, mode: 0o700 })
    const path = join(dir, manifest.sha256 + '.tar.gz')
    const valid = (bytes: Buffer) => bytes.length === manifest.bytes
      && createHash('sha256').update(bytes).digest('hex') === manifest.sha256
    const cached = await readFile(path).catch(() => null)
    if (cached && valid(cached)) return path
    const bytes = await bounded(await github(`releases/assets/${release.assetId}`, true), manifest.bytes)
    if (!valid(bytes)) throw new Error('Bundle digest mismatch')
    const temporary = path + '.' + process.pid + '.tmp'
    await writeFile(temporary, bytes, { mode: 0o600 })
    await rename(temporary, path)
    return path
  })()
  staging.set(manifest.sha256, task)
  try { return await task } finally { staging.delete(manifest.sha256) }
}
