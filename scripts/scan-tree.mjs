#!/usr/bin/env node
/**
 * Pre-publish sanitization scan for a repository or for `git log -p` output.
 *
 * Finds secrets, local filesystem paths, personal e-mail addresses and
 * caller-supplied private names that must not reach a public repository.
 *
 * Design rules learned the hard way:
 *   - Dotfiles are scanned. `.env`, `.npmrc`, `.pypirc`, `.netrc`, `.git-credentials`
 *     are exactly where credentials live; skipping "hidden" entries silently
 *     skipped the most valuable targets.
 *   - Credential-bearing hidden directories (`.aws`, `.ssh`, `.docker`, `.kube`)
 *     are scanned too.
 *   - Anything that could not be read or was too large to read is reported as
 *     `not-scanned`, never silently skipped. A clean result must mean "read
 *     everything and found nothing", not "did not look".
 *
 * CLI:
 *   node scan-tree.mjs <path>
 *   node scan-tree.mjs <path> --extra "my-provider-name,other-name"
 *   git log -p --all | node scan-tree.mjs --stdin
 *
 * Exit codes: 0 clean, 1 findings, 2 usage error.
 */

import { readdir, readFile, stat } from 'node:fs/promises'
import { join, extname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/** Extensions that are read as text. */
export const TEXT_EXT = new Set([
  '.ts', '.tsx', '.js', '.mjs', '.cjs', '.json', '.md', '.yml', '.yaml', '.txt',
  '.sh', '.ps1', '.py', '.toml', '.ini', '.cfg', '.env', '.html', '.css', '.xml',
  '.pem', '.key', '.crt', '.cer', '.conf', '.properties', '.service', '.tf', '.tfvars',
])

/** Extensions never read; a secret scanner is not useful on binary payloads. */
export const BINARY_EXT = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.bmp', '.pdf', '.zip', '.gz',
  '.tgz', '.tar', '.7z', '.rar', '.exe', '.dll', '.so', '.dylib', '.woff', '.woff2',
  '.ttf', '.otf', '.eot', '.mp3', '.mp4', '.mov', '.wav', '.webm', '.wasm', '.jar',
  '.class', '.p12', '.pfx', '.jks', '.sqlite', '.db', '.node', '.asar',
])

/**
 * Directories that are not part of the published tree and are expensive to walk.
 * This is an explicit list: a directory is never skipped merely for starting with a dot.
 */
export const SKIP_DIRS = new Set([
  '.git', 'node_modules', 'dist', 'build', 'out', '.next', '.nuxt', '.turbo',
  '.parcel-cache', '.cache', '.venv', 'venv', '.pnpm-store', 'coverage', '.yarn', 'vendor',
])

/** File names that hold credentials regardless of extension. */
const SENSITIVE_NAME = /^(?:credentials|config|id_(?:rsa|ed25519|ecdsa|dsa)|known_hosts|netrc)$/iu

const MAX_BYTES = 2 * 1024 * 1024

/**
 * Placeholder and example forms that are safe to publish.
 * Anything matched by an allowed pattern is reported as clean.
 */
export const ALLOWED = [
  /<DSH_HOME>/u, /<repo>/u, /<workspace>/u, /<custom-provider>/u, /<redacted>/u,
  /[A-Za-z]:[\\/]Users[\\/]<(?:user|you|name)>/iu, /\/(?:home|Users)\/<(?:user|you|name)>/iu,
  /users\.noreply\.github\.com/u, /example\.(?:com|org|net)/u, /localhost/u, /127\.0\.0\.1/u,
]

/** Detection rules, ordered by severity in the report. */
export const RULES = [
  { id: 'github-token', severity: 'critical', re: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/gu },
  { id: 'github-pat', severity: 'critical', re: /\bgithub_pat_[A-Za-z0-9_]{20,}\b/gu },
  { id: 'provider-key', severity: 'critical', re: /\bsk-[A-Za-z0-9]{20,}\b/gu },
  { id: 'aws-key', severity: 'critical', re: /\bAKIA[0-9A-Z]{16}\b/gu },
  { id: 'npm-token', severity: 'critical', re: /\b(?:npm|_authToken)\s*[=:]\s*['"]?[A-Za-z0-9._-]{20,}/giu },
  { id: 'private-key', severity: 'critical', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/gu },
  { id: 'bearer-token', severity: 'critical', re: /\bBearer\s+[A-Za-z0-9._-]{24,}/gu },
  {
    id: 'assigned-secret',
    severity: 'high',
    re: /\b(?:password|passwd|secret|api[_-]?key|access[_-]?token)\s*[:=]\s*['"]?[A-Za-z0-9._\-/+]{12,}/giu,
  },
  { id: 'windows-user-path', severity: 'high', re: /\b[A-Za-z]:[\\/]Users[\\/](?!<)[A-Za-z0-9._-]+/gu },
  { id: 'posix-user-path', severity: 'high', re: /(?:^|[\s"'(=])\/(?:home|Users)\/(?!<)[A-Za-z0-9._-]+/gmu },
  { id: 'workspace-path', severity: 'medium', re: /\b[A-Za-z]:[\\/](?:AI|WeChat|Users)\b[\\/](?!<)[^\s"'`)]*/gu },
  { id: 'email', severity: 'medium', re: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/gu },
]

const SEVERITY_ORDER = { critical: 0, high: 1, medium: 2 }

function isAllowed(line, match) {
  // Judge the *match*, not the whole line: a line that documents `<user>` in
  // one place must not silence a real home path somewhere else on the same line.
  if (ALLOWED.some(re => re.test(match))) return true
  // Fixtures that build a fake value at runtime never contain the full literal.
  return /placeholder|x{8,}|your[-_]token|test[-_]?(?:secret|key)/i.test(match)
}

/**
 * An assignment whose right-hand side is a reference, not a literal.
 *
 * `apiKey = this.apiKeyProvider` is a variable name, not a leaked key, but the
 * assignment heuristic used to flag it — the first real run reported it as a
 * high finding and the workaround was renaming a local variable. Dotted chains,
 * function calls and well-known environment prefixes are code, not secrets.
 *
 * @param {string} matchText full regex match, e.g. `apiKey = this.apiKeyProvider`
 * @returns {boolean}
 */
export function isCodeExpression(matchText) {
  const index = matchText.search(/[:=]/u)
  const value = (index === -1 ? matchText : matchText.slice(index + 1)).trim()
  if (/^(?:this|self|process|import|require|os|env|window|globalThis)\b/u.test(value)) return true
  if (/^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)+$/u.test(value)) return true
  if (/^[A-Za-z_$][\w$]*\s*\(/u.test(value)) return true
  return false
}

/**
 * Scan one block of text and return findings.
 * @param {string} label - file path or `<stdin>` shown in the report.
 * @param {string} text - full text to scan.
 * @param {string[]} [extraNames] - private names that must not appear anywhere.
 * @returns {Array<{label: string, line: number, id: string, severity: 'critical'|'high'|'medium', value: string}>}
 */
export function scanText(label, text, extraNames = []) {
  const findings = []
  const lines = text.split('\n')
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    for (const rule of RULES) {
      rule.re.lastIndex = 0
      let match
      while ((match = rule.re.exec(line)) !== null) {
        const value = match[0]
        const codeExpression = rule.id === 'assigned-secret' && isCodeExpression(value)
        if (!codeExpression && !isAllowed(line, value)) {
          findings.push({ label, line: i + 1, id: rule.id, severity: rule.severity, value: value.slice(0, 80) })
        }
        if (match[0].length === 0) break
      }
    }
    for (const name of extraNames) {
      if (name.length >= 3 && line.includes(name)) {
        findings.push({ label, line: i + 1, id: 'private-name', severity: 'high', value: name })
      }
    }
  }
  return findings
}

/**
 * Decide whether a file's contents should be read.
 * Dotfiles are included: `.env`, `.npmrc`, `.pypirc` and friends are the point.
 * @param {string} name - base name.
 * @returns {boolean}
 */
export function isScannable(name) {
  const ext = extname(name).toLowerCase()
  if (BINARY_EXT.has(ext)) return false
  if (TEXT_EXT.has(ext)) return true
  if (name.startsWith('.')) return true
  return SENSITIVE_NAME.test(name)
}

/**
 * Collect scannable text files under a directory.
 * @param {string} dir - directory to walk.
 * @param {{skips?: Array<{path: string, reason: string}>}} [options]
 * @returns {Promise<string[]>}
 */
export async function walk(dir, options = {}) {
  const out = []
  await collect(dir, out, options.skips ?? [])
  return out
}

async function collect(dir, out, skips) {
  let entries
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch (error) {
    skips.push({ path: dir, reason: `unreadable-directory: ${error.code ?? 'unknown'}` })
    return
  }
  for (const entry of entries) {
    const full = join(dir, entry.name)
    // `.git` is a directory in a normal checkout but a *file* in a linked
    // worktree; both are noise, and the file contains an absolute path.
    if (entry.name === '.git') continue
    if (entry.isDirectory()) {
      // Explicit noise list only: hidden directories such as .aws/.ssh/.docker stay in scope.
      if (!SKIP_DIRS.has(entry.name)) await collect(full, out, skips)
      continue
    }
    if (entry.isSymbolicLink()) continue
    if (!entry.isFile() || !isScannable(entry.name)) continue
    try {
      const info = await stat(full)
      if (info.size > MAX_BYTES) {
        skips.push({ path: full, reason: `oversized: ${info.size} bytes` })
        continue
      }
      out.push(full)
    } catch (error) {
      skips.push({ path: full, reason: `unreadable-file: ${error.code ?? 'unknown'}` })
    }
  }
}

/**
 * Scan a file or directory tree.
 * @param {string} target - file or directory path.
 * @param {{extraNames?: string[]}} [options]
 * @returns {Promise<{scanned: number, findings: ReturnType<typeof scanText>, skips: Array<{path: string, reason: string}>}>}
 */
export async function scanPath(target, options = {}) {
  const extraNames = options.extraNames ?? []
  const info = await stat(target).catch(() => undefined)
  if (info === undefined) throw new Error(`${target} does not exist`)
  const skips = []
  const files = info.isDirectory() ? await walk(target, { skips }) : [target]
  const findings = []
  for (const file of files) {
    let text
    try {
      text = await readFile(file, 'utf8')
    } catch (error) {
      skips.push({ path: file, reason: `unreadable-file: ${error.code ?? 'unknown'}` })
      continue
    }
    findings.push(...scanText(file, text, extraNames))
  }
  // Unread or oversized entries are findings, not silence: a clean run must mean
  // "read everything and found nothing".
  for (const skip of skips) {
    findings.push({ label: skip.path, line: 0, id: 'not-scanned', severity: 'medium', value: skip.reason })
  }
  return { scanned: files.length, findings, skips }
}

/** Sort findings for stable reporting: by severity, then by path. */
export function sortFindings(findings) {
  return [...findings].sort(
    (a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || a.label.localeCompare(b.label),
  )
}

export function formatFindings(findings) {
  return sortFindings(findings)
    .map(f => `${f.severity.toUpperCase().padEnd(8)} ${f.id.padEnd(16)} ${f.label}${f.line > 0 ? `:${f.line}` : ''}  ${f.value}`)
    .join('\n')
}

function parseArgv(argv) {
  const args = { _: [] }
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--stdin') args.stdin = true
    else if (argv[i] === '--extra') args.extra = argv[++i] ?? ''
    else args._.push(argv[i])
  }
  return args
}

function names(extra) {
  return (extra ?? '').split(',').map(s => s.trim()).filter(Boolean)
}

function report(findings) {
  if (findings.length === 0) {
    console.log('clean: read every scannable file, found no secrets, local paths or personal identifiers')
    process.exit(0)
  }
  console.log(formatFindings(findings))
  console.log(`\n${findings.length} finding(s) — replace with placeholders or remove before publishing`)
  process.exit(1)
}

async function main() {
  const args = parseArgv(process.argv.slice(2))

  if (args.stdin === true) {
    const chunks = []
    for await (const chunk of process.stdin) chunks.push(chunk)
    return report(scanText('<stdin>', Buffer.concat(chunks).toString('utf8'), names(args.extra)))
  }

  const target = args._[0]
  if (!target) {
    console.error('usage: node scan-tree.mjs <path> [--extra "name1,name2"] | --stdin')
    process.exit(2)
  }
  const { scanned, findings, skips } = await scanPath(target, { extraNames: names(args.extra) })
  console.log(`scanned ${scanned} text files${skips.length > 0 ? `, could not read ${skips.length} entr${skips.length === 1 ? 'y' : 'ies'}` : ''}`)
  return report(findings)
}

const invokedDirectly = process.argv[1] !== undefined
  && resolve(process.argv[1]) === fileURLToPath(import.meta.url)

if (invokedDirectly) await main()
