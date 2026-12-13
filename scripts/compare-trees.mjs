#!/usr/bin/env node
/**
 * Compare two working trees with line-ending and BOM normalization.
 *
 * Built for the "curated mirror" case: the publishable copy of a repository is
 * usually a copy of the development tree plus curated docs, minus internal
 * notes. Comparing by raw SHA-256 reports every file as different (CRLF vs LF),
 * which is what happened on the first attempt; normalizing text first leaves
 * only the files that actually differ in content.
 *
 * CLI:
 *   node scripts/compare-trees.mjs <a> <b>
 *   node scripts/compare-trees.mjs <a> <b> --exclude node_modules,dist --json
 *   node scripts/compare-trees.mjs <a> <b> --fail-on-diff   # exit 1 on any difference
 *
 * Exit codes: 0 compared, 1 differences with --fail-on-diff, 2 usage error.
 */

import { readdir, readFile } from 'node:fs/promises'
import { extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export class UsageError extends Error {}

export const SKIP_DIRS = new Set([
  '.git', 'node_modules', 'dist', 'build', 'out', 'coverage', '.next', '.nuxt',
  '.turbo', '.cache', '.venv', 'venv', '.pnpm-store', '.yarn', 'vendor', 'local-data',
])

export const BINARY_EXT = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.bmp', '.pdf', '.zip', '.gz',
  '.tgz', '.tar', '.7z', '.rar', '.exe', '.dll', '.so', '.dylib', '.woff', '.woff2',
  '.ttf', '.otf', '.eot', '.mp3', '.mp4', '.mov', '.wav', '.webm', '.wasm', '.jar',
  '.class', '.p12', '.pfx', '.jks', '.sqlite', '.db', '.node', '.asar', '.glb', '.gltf',
])

/** Normalize text for comparison: drop a UTF-8 BOM and unify line endings. */
export function normalizeText(text) {
  return text.replace(/^\uFEFF/u, '').replace(/\r\n?/gu, '\n')
}

function isBinary(name) {
  return BINARY_EXT.has(extname(name).toLowerCase())
}

async function walk(root, dir, out, excludes) {
  const entries = await readdir(dir, { withFileTypes: true })
  for (const entry of entries) {
    const full = join(dir, entry.name)
    if (entry.name === '.git') continue
    const relative = full.slice(root.length + 1).split('\\').join('/')
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue
      if (excludes.some(prefix => relative === prefix || relative.startsWith(`${prefix}/`))) continue
      await walk(root, full, out, excludes)
      continue
    }
    if (!entry.isFile()) continue
    out.set(relative, full)
  }
}

/**
 * Compare two directories.
 * @param {string} a
 * @param {string} b
 * @param {{exclude?: string[]}} [options]
 * @returns {Promise<{onlyA: string[], onlyB: string[], textDiff: string[], binaryDiff: string[], same: number}>}
 */
export async function compareTrees(a, b, options = {}) {
  const excludes = options.exclude ?? []
  const left = new Map()
  const right = new Map()
  await walk(resolve(a), resolve(a), left, excludes)
  await walk(resolve(b), resolve(b), right, excludes)
  const onlyA = [...left.keys()].filter(key => !right.has(key)).sort()
  const onlyB = [...right.keys()].filter(key => !left.has(key)).sort()
  const textDiff = []
  const binaryDiff = []
  let same = 0
  for (const [relative, leftPath] of left) {
    if (!right.has(relative)) continue
    if (isBinary(relative)) {
      const [x, y] = await Promise.all([readFile(leftPath), readFile(right.get(relative))])
      if (x.equals(y)) same++
      else binaryDiff.push(relative)
      continue
    }
    const [x, y] = await Promise.all([
      readFile(leftPath, 'utf8').then(text => normalizeText(text)),
      readFile(right.get(relative), 'utf8').then(text => normalizeText(text)),
    ])
    if (x === y) same++
    else textDiff.push(relative)
  }
  return { onlyA, onlyB, textDiff: textDiff.sort(), binaryDiff: binaryDiff.sort(), same }
}

function parseArgs(argv) {
  const args = { _: [], exclude: [], json: false, failOnDiff: false }
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i]
    if (token === '--json') args.json = true
    else if (token === '--fail-on-diff') args.failOnDiff = true
    else if (token === '--exclude') args.exclude.push(...(argv[++i] ?? '').split(',').map(s => s.trim()).filter(Boolean))
    else if (token === '--help') args.help = true
    else if (token.startsWith('--')) throw new UsageError(`unknown option ${token}`)
    else args._.push(token)
  }
  return args
}

function printSection(title, list, limit = 40) {
  if (list.length === 0) return
  console.log(`${title} (${list.length}):`)
  for (const item of list.slice(0, limit)) console.log(`  ${item}`)
  if (list.length > limit) console.log(`  ... and ${list.length - limit} more`)
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  if (args.help === true || args._.length !== 2) {
    console.log('usage: node compare-trees.mjs <a> <b> [--exclude dir1,dir2] [--json] [--fail-on-diff]')
    if (args.help === true) return
    throw new UsageError('two directories are required')
  }
  const result = await compareTrees(args._[0], args._[1], { exclude: args.exclude })
  if (args.json) {
    console.log(JSON.stringify(result, null, 2))
  } else {
    console.log(`same: ${result.same} | only in a: ${result.onlyA.length} | only in b: ${result.onlyB.length} | text differs: ${result.textDiff.length} | binary differs: ${result.binaryDiff.length}`)
    printSection('only in a', result.onlyA)
    printSection('only in b', result.onlyB)
    printSection('text differs (after EOL/BOM normalization)', result.textDiff)
    printSection('binary differs', result.binaryDiff)
  }
  const differences = result.onlyA.length + result.onlyB.length + result.textDiff.length + result.binaryDiff.length
  if (args.failOnDiff === true && differences > 0) process.exit(1)
}

const invokedDirectly = process.argv[1] !== undefined
  && resolve(process.argv[1]) === fileURLToPath(import.meta.url)

if (invokedDirectly) {
  try {
    await main()
  } catch (error) {
    console.error(`error: ${error.message}`)
    process.exit(error instanceof UsageError ? 2 : 1)
  }
}
