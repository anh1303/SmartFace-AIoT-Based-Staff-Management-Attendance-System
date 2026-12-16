#!/usr/bin/env node
/**
 * Zero-dependency HTTP latency & throughput benchmark (p50 / p95 / p99).
 * Usage:
 *   node scripts/benchmark-p95.mjs --url http://127.0.0.1:3000 --path /ready --requests 200 --concurrency 20 --p95-budget-ms 250
 */
import { performance } from 'node:perf_hooks'

function parseArgs(argv) {
  const args = {
    url: process.env.BENCH_URL || 'http://127.0.0.1:3000',
    path: process.env.BENCH_PATH || '/ready',
    requests: Number(process.env.BENCH_REQUESTS || 200),
    concurrency: Number(process.env.BENCH_CONCURRENCY || 20),
    p95BudgetMs: Number(process.env.BENCH_P95_BUDGET_MS || 500),
    cookie: process.env.BENCH_COOKIE || '',
  }
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i]
    const val = argv[i + 1]
    if (!val) continue
    if (key === '--url') args.url = val
    else if (key === '--path') args.path = val
    else if (key === '--requests') args.requests = Math.max(1, Number(val))
    else if (key === '--concurrency') args.concurrency = Math.max(1, Number(val))
    else if (key === '--p95-budget-ms') args.p95BudgetMs = Math.max(1, Number(val))
    else if (key === '--cookie') args.cookie = val
  }
  return args
}

function percentile(sorted, p) {
  if (sorted.length === 0) return 0
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)
  return Number(sorted[idx].toFixed(2))
}

async function main() {
  const opts = parseArgs(process.argv.slice(2))
  const target = new URL(opts.path, opts.url).toString()
  const headers = opts.cookie ? { cookie: opts.cookie } : {}

  const latencies = []
  let errors = 0
  let cursor = 0

  const startedAt = performance.now()

  const worker = async () => {
    while (true) {
      const idx = cursor++
      if (idx >= opts.requests) return
      const reqStart = performance.now()
      try {
        const res = await fetch(target, { headers })
        await res.arrayBuffer()
        if (!res.ok) errors++
      } catch {
        errors++
      } finally {
        latencies.push(performance.now() - reqStart)
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(opts.concurrency, opts.requests) }, () => worker()))
  const elapsedSec = Math.max(0.001, (performance.now() - startedAt) / 1000)

  latencies.sort((a, b) => a - b)
  const errorRate = Number(((errors / opts.requests) * 100).toFixed(2))
  const summary = {
    target,
    requests: opts.requests,
    concurrency: opts.concurrency,
    errors,
    errorRatePct: errorRate,
    rps: Number((opts.requests / elapsedSec).toFixed(1)),
    minMs: Number((latencies[0] ?? 0).toFixed(2)),
    p50Ms: percentile(latencies, 50),
    p95Ms: percentile(latencies, 95),
    p99Ms: percentile(latencies, 99),
    maxMs: Number((latencies[latencies.length - 1] ?? 0).toFixed(2)),
    p95BudgetMs: opts.p95BudgetMs,
    passed: errorRate <= 1 && percentile(latencies, 95) <= opts.p95BudgetMs,
  }

  console.log(JSON.stringify(summary, null, 2))
  if (!summary.passed) {
    process.exitCode = 1
  }
}

await main()
