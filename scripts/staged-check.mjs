#!/usr/bin/env node
/**
 * Verify that the staged file list of a release branch matches the publishing
 * whitelist exactly.
 *
 * Why this exists: `git checkout --orphan <branch> <start-point>` leaves the
 * index populated with the start point's tree, so every file of the base commit
 * is already staged. Adding a few whitelisted paths does not unstage anything,
 * and the next `git commit` publishes the whole index — including files the
 * whitelist was meant to exclude.
 *
 * Clearing the index (`git read-tree --empty`) fixes that, but only a check of
 * the resulting list proves the whitelist was honoured. This script is that
 * check.
 *
 * Usage:
 *   git diff --cached --name-only > staged.txt
 *   node staged-check.mjs --staged staged.txt --allow .publish-allow
 *   git diff --cached --name-only | node staged-check.mjs --stdin --allow .publish-allow
 *
 * Allow file format (one entry per line, `#` starts a comment):
 *   README.md            exact path
 *   docs/                directory prefix (everything under it)
 *   !docs/internal.md    exclusion; wins over includes
 *
 * Exit codes: 0 the staged list is exactly what the whitelist permits,
 *             1 extras or unused entries, 2 usage error.
 */

import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/** Thrown for caller mistakes; the CLI maps it to exit code 2. */
export class UsageError extends Error {}

/**
 * Remove a UTF-8 BOM if a Windows tool wrote one.
 * PowerShell's `Out-File -Encoding utf8` emits a BOM by default, which would
 * otherwise turn the first path into `\uFEFFREADME.md` and read as an extra.
 * @param {string} text
 * @returns {string}
 */
export function stripBom(text) {
  return text.charCodeAt(0) === 0xFEFF ? text.slice(1) : text
}

/**
 * Parse a whitelist file into include and exclude patterns.
 * @param {string} text - raw whitelist file contents.
 * @returns {{include: string[], exclude: string[]}}
 */
export function parseAllow(text) {
  const include = []
  const exclude = []
  for (const rawLine of stripBom(text).split('\n')) {
    const line = rawLine.replace(/\r$/u, '').trim()
    if (line.length === 0 || line.startsWith('#')) continue
    if (line.startsWith('!')) {
      const pattern = line.slice(1).trim()
      if (pattern.length > 0) exclude.push(pattern)
      continue
    }
    include.push(line)
  }
  return { include, exclude }
}

/**
 * Normalize a staged path for comparison: forward slashes, no leading `./`.
 * @param {string} path
 * @returns {string}
 */
export function normalizePath(path) {
  return stripBom(path).replace(/\\/gu, '/').replace(/^\.\//u, '')
}

/**
 * Whether a single pattern matches a path.
 * A trailing slash means "this directory and everything under it".
 * @param {string} pattern
 * @param {string} path - already normalized.
 * @returns {boolean}
 */
export function matchesPattern(pattern, path) {
  const normalized = normalizePath(pattern)
  if (normalized.endsWith('/')) return path === normalized.slice(0, -1) || path.startsWith(normalized)
  return path === normalized
}

/**
 * @param {string[]} patterns
 * @param {string} path
 * @returns {boolean}
 */
export function matchesAny(patterns, path) {
  return patterns.some(pattern => matchesPattern(pattern, path))
}

/**
 * Compare a staged list against a whitelist.
 * @param {string[]} staged - file paths from `git diff --cached --name-only`.
 * @param {{include: string[], exclude: string[]}} allow
 * @returns {{ok: boolean, files: string[], extras: string[], unused: string[]}}
 */
export function checkStaged(staged, allow) {
  const files = staged.map(normalizePath).filter(p => p.length > 0)
  const extras = []
  const permitted = []
  for (const file of files) {
    const included = matchesAny(allow.include, file)
    const excluded = matchesAny(allow.exclude, file)
    if (included && !excluded) permitted.push(file)
    else extras.push(file)
  }
  const unused = allow.include.filter(
    pattern => !files.some(file => matchesPattern(pattern, file)),
  )
  return {
    ok: extras.length === 0 && unused.length === 0,
    files: permitted,
    extras,
    unused,
  }
}

/**
 * Render a human-readable report.
 * @param {ReturnType<typeof checkStaged>} result
 */
export function formatReport(result) {
  if (result.ok) {
    return `ok: ${result.files.length} staged file(s), all permitted by the whitelist`
  }
  const lines = []
  if (result.extras.length > 0) {
    lines.push(`staged but NOT permitted (${result.extras.length}) — these would be published:`)
    for (const file of result.extras) lines.push(`  + ${file}`)
  }
  if (result.unused.length > 0) {
    lines.push(`whitelist entries matching nothing (${result.unused.length}) — likely a typo:`)
    for (const pattern of result.unused) lines.push(`  ? ${pattern}`)
  }
  return lines.join('\n')
}

/**
 * Split CLI arguments.
 * @param {string[]} argv
 */
export function parseArgs(argv) {
  const args = { _: [] }
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i]
    if (token === '--stdin' || token === '--help') {
      args[token.slice(2)] = true
      continue
    }
    if (token === '--staged' || token === '--allow') {
      const value = argv[++i]
      if (value === undefined) throw new UsageError(`${token} needs a value`)
      args[token.slice(2)] = value
      continue
    }
    args._.push(token)
  }
  return args
}

const HELP = `Verify a release branch's staged files against a publishing whitelist.

  node staged-check.mjs --staged staged.txt --allow .publish-allow
  git diff --cached --name-only | node staged-check.mjs --stdin --allow .publish-allow

Generate the staged list with:
  git diff --cached --name-only > staged.txt

Exit codes: 0 exact match, 1 extras or unused entries, 2 usage error.`

async function readStdin() {
  const chunks = []
  for await (const chunk of process.stdin) chunks.push(chunk)
  return Buffer.concat(chunks).toString('utf8')
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  if (args.help === true) {
    console.log(HELP)
    return
  }
  if (typeof args.allow !== 'string') throw new UsageError('--allow <whitelist file> is required')

  let stagedText
  if (args.stdin === true) {
    stagedText = await readStdin()
  } else if (typeof args.staged === 'string') {
    stagedText = await readFile(resolve(args.staged), 'utf8')
  } else {
    throw new UsageError('pass --staged <file> or --stdin')
  }

  const allowText = await readFile(resolve(args.allow), 'utf8')
  const stagedLines = stagedText
    .split('\n')
    .map(line => line.replace(/\r$/u, ''))
    .filter(line => line.length > 0)
  const result = checkStaged(stagedLines, parseAllow(allowText))
  console.log(formatReport(result))
  if (!result.ok) process.exitCode = 1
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
