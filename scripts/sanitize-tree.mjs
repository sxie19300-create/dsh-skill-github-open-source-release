#!/usr/bin/env node
/**
 * Replace configured literals in every text file of a tree.
 *
 * The point is not the replacement — it is that this file runs unchanged inside
 * `git filter-branch --tree-filter`, so a history rewrite applies exactly the
 * same rules as the dry run you validated first.
 *
 * CLI:
 *   node scripts/sanitize-tree.mjs <path>
 *   node scripts/sanitize-tree.mjs <path> --map "C:\\Users\\me=<user>" --map "D:\\work\\repo=<repo>"
 *   node scripts/sanitize-tree.mjs <path> --rules rules.json [--dry-run] [--report]
 *
 * rules.json: { "maps": [["old", "new"], ...] }
 *
 * Maps are applied in order, so put longer paths before their prefixes.
 * Placeholders must be ones the scanner allows (`<repo>`, `<workspace>`,
 * `<user>`, `<DSH_HOME>`); swapping one plain account name for another still
 * matches the "windows user path" rule and leaves the scan red.
 *
 * Exit codes: 0 done, 2 usage error.
 */

import { readdir, readFile, writeFile } from 'node:fs/promises'
import { extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export class UsageError extends Error {}

export const SKIP_DIRS = new Set([
  '.git', 'node_modules', 'dist', 'build', 'out', 'coverage', '.next', '.nuxt',
  '.turbo', '.cache', '.venv', 'venv', '.pnpm-store', '.yarn', 'vendor',
])

export const BINARY_EXT = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.bmp', '.pdf', '.zip', '.gz',
  '.tgz', '.tar', '.7z', '.rar', '.exe', '.dll', '.so', '.dylib', '.woff', '.woff2',
  '.ttf', '.otf', '.eot', '.mp3', '.mp4', '.mov', '.wav', '.webm', '.wasm', '.jar',
  '.class', '.p12', '.pfx', '.jks', '.sqlite', '.db', '.node', '.asar', '.glb', '.gltf',
])

/**
 * Apply literal maps in order.
 * @param {string} text
 * @param {Array<[string, string]>} maps
 * @returns {string}
 */
export function sanitizeText(text, maps) {
  let result = text
  for (const [from, to] of maps) {
    if (from.length === 0) continue
    result = result.split(from).join(to)
  }
  return result
}

/**
 * Parse repeated `--map old=new` pairs; `=` inside the left side is allowed.
 * @param {string[]} raw
 * @returns {Array<[string, string]>}
 */
export function parseMaps(raw) {
  return raw.map(pair => {
    const index = pair.indexOf('=')
    if (index <= 0) throw new UsageError(`invalid --map, expected old=new: ${pair}`)
    return [pair.slice(0, index), pair.slice(index + 1)]
  })
}

/**
 * Validate a rules file: an array of [old, new] string pairs.
 * @param {unknown} value
 * @returns {Array<[string, string]>}
 */
export function validateRules(value) {
  const maps = Array.isArray(value) ? value : value?.maps
  if (!Array.isArray(maps)) throw new UsageError('rules must be [[old, new], ...] or { "maps": [...] }')
  return maps.map(pair => {
    if (!Array.isArray(pair) || pair.length !== 2 || typeof pair[0] !== 'string' || typeof pair[1] !== 'string') {
      throw new UsageError('every rule must be a [old, new] string pair')
    }
    if (pair[0].length === 0) throw new UsageError('a rule cannot have an empty old value')
    return [pair[0], pair[1]]
  })
}

async function walk(dir, out) {
  const entries = await readdir(dir, { withFileTypes: true })
  for (const entry of entries) {
    const full = join(dir, entry.name)
    // A linked worktree has a `.git` file pointing at the main repository.
    if (entry.name === '.git') continue
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) await walk(full, out)
      continue
    }
    if (!entry.isFile()) continue
    if (BINARY_EXT.has(extname(entry.name).toLowerCase())) continue
    out.push(full)
  }
  return out
}

/**
 * Rewrite a tree in place.
 * @param {string} root
 * @param {Array<[string, string]>} maps
 * @param {{dryRun?: boolean}} [options]
 * @returns {Promise<{files: number, changed: string[]}>}
 */
export async function sanitizeTree(root, maps, options = {}) {
  const files = await walk(resolve(root), [])
  const changed = []
  for (const file of files) {
    const raw = await readFile(file, 'utf8')
    const cleaned = sanitizeText(raw, maps)
    if (cleaned === raw) continue
    changed.push(file)
    if (options.dryRun !== true) await writeFile(file, cleaned, 'utf8')
  }
  return { files: files.length, changed }
}

function parseArgs(argv) {
  const args = { _: [], map: [], dryRun: false, report: false }
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i]
    if (token === '--dry-run') args.dryRun = true
    else if (token === '--report') args.report = true
    else if (token === '--map') args.map.push(argv[++i] ?? '')
    else if (token === '--rules') args.rules = argv[++i]
    else if (token === '--help') args.help = true
    else if (token.startsWith('--')) throw new UsageError(`unknown option ${token}`)
    else args._.push(token)
  }
  return args
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  if (args.help === true) {
    console.log('usage: node sanitize-tree.mjs <path> --map "old=new" [--rules rules.json] [--dry-run] [--report]')
    return
  }
  const target = args._[0]
  if (target === undefined) throw new UsageError('a path is required')
  let maps = parseMaps(args.map)
  if (args.rules !== undefined) {
    const parsed = JSON.parse(await readFile(resolve(args.rules), 'utf8'))
    maps = [...validateRules(parsed), ...maps]
  }
  if (maps.length === 0) throw new UsageError('pass at least one --map or --rules')
  const { files, changed } = await sanitizeTree(target, maps, { dryRun: args.dryRun })
  console.log(`${args.dryRun ? 'would change' : 'changed'} ${changed.length} of ${files} text files`)
  if (args.report) for (const file of changed) console.log(`  ${file}`)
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
