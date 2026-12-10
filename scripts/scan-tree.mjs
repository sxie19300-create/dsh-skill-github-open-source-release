#!/usr/bin/env node
/**
 * Pre-publish sanitization scan for a repository or for `git log -p` output.
 *
 * Finds secrets, local filesystem paths, personal e-mail addresses and
 * caller-supplied private names that must not reach a public repository.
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

export const TEXT_EXT = new Set([
  '.ts', '.tsx', '.js', '.mjs', '.cjs', '.json', '.md', '.yml', '.yaml', '.txt',
  '.sh', '.ps1', '.py', '.toml', '.ini', '.cfg', '.env', '.html', '.css', '.xml',
])

export const SKIP_DIRS = new Set(['.git', 'node_modules', 'dist', 'build', '.next', '.cache', 'coverage'])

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
  if (ALLOWED.some(re => re.test(line))) return true
  // Fixtures that build a fake value at runtime never contain the full literal.
  return /placeholder|x{8,}|your[-_]token|test[-_]?(?:secret|key)/i.test(match)
}

/**
 * Scan one block of text and append findings.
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
        if (!isAllowed(line, value)) {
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
 * Collect scannable text files under a directory.
 * @param {string} dir - directory to walk.
 * @returns {Promise<string[]>}
 */
export async function walk(dir) {
  const out = []
  await collect(dir, out)
  return out
}

async function collect(dir, out) {
  let entries
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch {
    return
  }
  for (const entry of entries) {
    if (entry.name.startsWith('.') && entry.name !== '.github') continue
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) await collect(full, out)
      continue
    }
    if (!entry.isFile() || !TEXT_EXT.has(extname(entry.name))) continue
    try {
      const info = await stat(full)
      if (info.size <= MAX_BYTES) out.push(full)
    } catch {
      /* unreadable file: skip */
    }
  }
}

/**
 * Scan a file or directory tree.
 * @param {string} target - file or directory path.
 * @param {{extraNames?: string[]}} [options]
 * @returns {Promise<{scanned: number, findings: ReturnType<typeof scanText>}>}
 */
export async function scanPath(target, options = {}) {
  const extraNames = options.extraNames ?? []
  const info = await stat(target).catch(() => undefined)
  if (info === undefined) throw new Error(`${target} does not exist`)
  const files = info.isDirectory() ? await walk(target) : [target]
  const findings = []
  for (const file of files) {
    let text
    try {
      text = await readFile(file, 'utf8')
    } catch {
      continue
    }
    findings.push(...scanText(file, text, extraNames))
  }
  return { scanned: files.length, findings }
}

/** Sort findings for stable reporting. */
export function sortFindings(findings) {
  return [...findings].sort(
    (a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || a.label.localeCompare(b.label),
  )
}

export function formatFindings(findings) {
  return sortFindings(findings)
    .map(f => `${f.severity.toUpperCase().padEnd(8)} ${f.id.padEnd(16)} ${f.label}:${f.line}  ${f.value}`)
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

async function main() {
  const args = parseArgv(process.argv.slice(2))

  if (args.stdin === true) {
    const chunks = []
    for await (const chunk of process.stdin) chunks.push(chunk)
    const findings = scanText('<stdin>', Buffer.concat(chunks).toString('utf8'), names(args.extra))
    return report(findings)
  }

  const target = args._[0]
  if (!target) {
    console.error('usage: node scan-tree.mjs <path> [--extra "name1,name2"] | --stdin')
    process.exit(2)
  }
  const { scanned, findings } = await scanPath(target, { extraNames: names(args.extra) })
  console.log(`scanned ${scanned} text files`)
  return report(findings)
}

function names(extra) {
  return (extra ?? '').split(',').map(s => s.trim()).filter(Boolean)
}

function report(findings) {
  if (findings.length === 0) {
    console.log('clean: no secrets, local paths or personal identifiers found')
    process.exit(0)
  }
  console.log(formatFindings(findings))
  console.log(`\n${findings.length} finding(s) — replace with placeholders or remove before publishing`)
  process.exit(1)
}

const invokedDirectly = process.argv[1] !== undefined
  && resolve(process.argv[1]) === fileURLToPath(import.meta.url)

if (invokedDirectly) await main()
