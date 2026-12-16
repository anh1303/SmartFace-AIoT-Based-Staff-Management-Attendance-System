#!/usr/bin/env node
/**
 * Verifies live Reverse Proxy / Nginx / Railway security & cache headers + API readiness.
 * Usage:
 *   node scripts/verify-deployment-headers.mjs --web-url https://your-frontend.example --api-url https://your-api.example
 */

function parseArgs(argv) {
  const args = {
    webUrl: process.env.WEB_URL || 'http://127.0.0.1:8080',
    apiUrl: process.env.API_URL || '',
  }
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--web-url' && argv[i + 1]) args.webUrl = argv[i + 1]
    if (argv[i] === '--api-url' && argv[i + 1]) args.apiUrl = argv[i + 1]
  }
  if (!args.apiUrl) args.apiUrl = args.webUrl
  return args
}

async function check(name, fn) {
  try {
    const detail = await fn()
    console.log(`PASS  ${name}${detail ? ` — ${detail}` : ''}`)
    return true
  } catch (err) {
    console.error(`FAIL  ${name} — ${err instanceof Error ? err.message : String(err)}`)
    return false
  }
}

function assert(cond, message) {
  if (!cond) throw new Error(message)
}

async function main() {
  const { webUrl, apiUrl } = parseArgs(process.argv.slice(2))
  let passed = true
  let assetPath = null

  for (const pagePath of ['/', '/login']) {
    const ok = await check(`HTML security headers on ${pagePath}`, async () => {
      const res = await fetch(new URL(pagePath, webUrl))
      assert(res.status === 200, `Expected 200, got ${res.status}`)
      const csp = res.headers.get('content-security-policy') || ''
      assert(csp.includes("frame-ancestors 'none'"), `Missing frame-ancestors 'none' in CSP: ${csp}`)
      assert(csp.includes("object-src 'none'"), `Missing object-src 'none' in CSP: ${csp}`)
      assert(csp.includes("base-uri 'self'"), `Missing base-uri 'self' in CSP: ${csp}`)
      assert(
        (res.headers.get('x-frame-options') || '').toUpperCase() === 'DENY',
        `Expected X-Frame-Options: DENY, got ${res.headers.get('x-frame-options')}`
      )
      assert(
        (res.headers.get('x-content-type-options') || '').toLowerCase() === 'nosniff',
        `Expected X-Content-Type-Options: nosniff, got ${res.headers.get('x-content-type-options')}`
      )
      assert(
        (res.headers.get('referrer-policy') || '').includes('strict-origin-when-cross-origin'),
        `Unexpected Referrer-Policy: ${res.headers.get('referrer-policy')}`
      )
      const perm = res.headers.get('permissions-policy') || ''
      assert(perm.includes('camera=(self)'), `Unexpected Permissions-Policy: ${perm}`)

      const html = await res.text()
      const match = html.match(/\/assets\/index-[A-Za-z0-9_-]+\.js/)
      if (match) assetPath = match[0]
      return `CSP & security headers verified`
    })
    passed = passed && ok
  }

  if (assetPath) {
    const ok = await check(`Immutable caching on ${assetPath}`, async () => {
      const res = await fetch(new URL(assetPath, webUrl))
      assert(res.status === 200, `Expected 200, got ${res.status}`)
      const cc = res.headers.get('cache-control') || ''
      assert(cc.includes('immutable'), `Expected immutable Cache-Control, got: ${cc}`)
      return cc
    })
    passed = passed && ok
  }

  const healthOk = await check('Backend GET /health (liveness)', async () => {
    const res = await fetch(new URL('/health', apiUrl))
    assert(res.status === 200, `Expected 200, got ${res.status}`)
    return '200 OK'
  })
  passed = passed && healthOk

  const readyOk = await check('Backend GET /ready (DB & optional Redis readiness)', async () => {
    const res = await fetch(new URL('/ready', apiUrl))
    assert(res.status === 200, `Expected 200, got ${res.status}`)
    const json = await res.json()
    assert(json?.data?.database === 'ok', `Unexpected /ready payload: ${JSON.stringify(json)}`)
    return `database=${json.data.database}, redis=${json.data.redis}`
  })
  passed = passed && readyOk

  if (!passed) process.exitCode = 1
}

await main()
