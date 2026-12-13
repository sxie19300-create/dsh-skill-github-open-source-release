#!/usr/bin/env node
/**
 * Rewrite a commit range so a repository's history is as clean as its working
 * tree: literal replacements across every text file of every commit, plus an
 * optional author/committer e-mail mapping.
 *
 * Why a script: the first hand-written attempt replaced a home path with a
 * plain account name instead of a placeholder, which still matches the
 * "windows user path" rule — the whole rewrite had to be thrown away and
 * repeated with `<user>`. The dry run below exists so that mistake costs one
 * minute, not one rewrite.
 *
 * The rewrite applies the exact same sanitize-tree rules that the dry run
 * validated, using `git filter-branch --tree-filter`.
 *
 * CLI:
 *   node scripts/history-rewrite.mjs --repo <path> --base <sha> --branch <name> --rules rules.json
 *   node scripts/history-rewrite.mjs ... --dry-run        # validate only (default when --yes is absent)
 *   node scripts/history-rewrite.mjs ... --author-email "old@example.com=<user>@users.noreply.github.com" --yes
 *
 * rules.json: { "maps": [["C:\\Users\\me", "<user>"], ["D:\\work\\repo", "<repo>"]] }
 *
 * Only `<base>..<branch>` is rewritten, so shared scaffold commits keep their
 * SHAs. Push the result with `--force-with-lease` (scripts/push.mjs --lease).
 *
 * Exit codes: 0 clean, 1 findings or failure, 2 usage error.
 */

import { spawnSync } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { sanitizeTree, validateRules, UsageError } from './sanitize-tree.mjs'
import { isScannable, scanText } from './scan-tree.mjs'

const HELP = `Rewrite <base>..<branch> with sanitization rules.

  --repo <path>            repository directory (default: current)
  --base <sha>             first commit that stays untouched
  --branch <name>          branch to rewrite (default: current branch)
  --rules <file>           JSON: [[old, new], ...] or { "maps": [...] }
  --author-email old=new   rewrite author and committer e-mail (repeatable)
  --dry-run                validate on a scratch worktree (default when --yes is absent)
  --yes                    perform the rewrite (creates refs/original backup)
  --keep-temp              keep the scratch worktree for inspection`

export class RewriteUsageError extends UsageError {}

function parseArgs(argv) {
  const args = { _: [], 'author-email': [], 'dry-run': false, yes: false, 'keep-temp': false }
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i]
    if (token === '--help') args.help = true
    else if (token === '--dry-run') args['dry-run'] = true
    else if (token === '--yes') args.yes = true
    else if (token === '--keep-temp') args['keep-temp'] = true
    else if (token === '--repo') args.repo = argv[++i]
    else if (token === '--base') args.base = argv[++i]
    else if (token === '--branch') args.branch = argv[++i]
    else if (token === '--rules') args.rules = argv[++i]
    else if (token === '--author-email') args['author-email'].push(argv[++i])
    else if (token.startsWith('--')) throw new RewriteUsageError(`unknown option ${token}`)
    else args._.push(token)
  }
  return args
}

/** Quote a value for the POSIX shell snippet that git filter-branch evaluates. */
export function shellQuote(value) {
  return `'${String(value).replace(/'/gu, `'\\''`)}'`
}

/**
 * Build the `--env-filter` snippet that rewrites author/committer e-mail.
 * @param {Array<[string, string]>} pairs
 * @returns {string}
 */
export function buildEnvFilter(pairs) {
  const lines = []
  for (const [from, to] of pairs) {
    lines.push(
      `if [ "$GIT_AUTHOR_EMAIL" = ${shellQuote(from)} ]; then export GIT_AUTHOR_EMAIL=${shellQuote(to)}; fi`,
      `if [ "$GIT_COMMITTER_EMAIL" = ${shellQuote(from)} ]; then export GIT_COMMITTER_EMAIL=${shellQuote(to)}; fi`,
    )
  }
  return lines.join('\n')
}

function git(repo, args, options = {}) {
  const result = spawnSync('git', args, {
    cwd: repo,
    encoding: 'utf8',
    windowsHide: true,
    maxBuffer: 512 * 1024 * 1024,
    ...options,
  })
  if (result.status !== 0 && options.allowFailure !== true) {
    throw new Error(`git ${args.join(' ')} failed:\n${result.stderr ?? ''}${result.stdout ?? ''}`)
  }
  return result
}

function requireClean(repo) {
  const status = git(repo, ['status', '--porcelain']).stdout.trim()
  if (status.length > 0) {
    throw new RewriteUsageError('working tree is dirty; commit or stash first so the rewrite is reproducible')
  }
}

async function loadRules(file) {
  if (file === undefined) return []
  return validateRules(JSON.parse(await readFile(resolve(file), 'utf8')))
}

function parseEmailPairs(raw) {
  return raw.map(pair => {
    const index = pair.lastIndexOf('=')
    if (index <= 0 || index === pair.length - 1) throw new RewriteUsageError(`invalid --author-email: ${pair}`)
    return [pair.slice(0, index), pair.slice(index + 1)]
  })
}

async function dryRun(repo, branch, maps, keepTemp) {
  const scratch = await mkdtemp(join(tmpdir(), 'history-rewrite-'))
  const worktree = join(scratch, 'tree')
  let added = false
  try {
    git(repo, ['worktree', 'add', '--detach', worktree, branch])
    added = true
    const { files, changed } = await sanitizeTree(worktree, maps)
    console.log(`dry run: would change ${changed.length} of ${files} files`)
    // Scan what Git would publish (tracked files), not the scratch worktree's
    // `.git` pointer or an editor's untracked scratch file.
    const tracked = git(worktree, ['ls-files', '-z']).stdout.split('\0').filter(Boolean)
    const findings = []
    for (const relative of tracked) {
      if (!isScannable(relative)) continue
      findings.push(...scanText(relative, await readFile(join(worktree, relative), 'utf8')))
    }
    if (findings.length > 0) {
      for (const finding of findings.slice(0, 40)) {
        console.log(`${finding.severity.toUpperCase().padEnd(8)} ${finding.id.padEnd(18)} ${finding.label}:${finding.line}  ${finding.value}`)
      }
      throw new Error(`${findings.length} finding(s) remain after the rules — add maps until the scratch tree scans clean`)
    }
    console.log('dry run: sanitized scratch tree scans clean; safe to rewrite')
  } finally {
    if (added && keepTemp !== true) {
      git(repo, ['worktree', 'remove', '--force', worktree], { allowFailure: true })
    }
    if (keepTemp !== true) await rm(scratch, { recursive: true, force: true })
    else console.log(`scratch worktree kept at ${worktree}`)
  }
}

async function rewrite(repo, base, branch, maps, emailPairs) {
  const scratch = await mkdtemp(join(tmpdir(), 'history-rewrite-rules-'))
  const rulesFile = join(scratch, 'rules.json')
  try {
    await writeFile(rulesFile, JSON.stringify({ maps }), 'utf8')
    const tool = resolve(fileURLToPath(import.meta.url), '..', 'sanitize-tree.mjs')
    const treeFilter = `node "${tool}" . --rules "${rulesFile}"`
    const envFilter = emailPairs.length > 0 ? buildEnvFilter(emailPairs) : undefined
    const args = ['filter-branch', '--force']
    if (envFilter !== undefined) args.push('--env-filter', envFilter)
    args.push('--tree-filter', treeFilter, '--', `${base}..${branch}`)
    const result = spawnSync('git', args, {
      cwd: repo,
      encoding: 'utf8',
      stdio: 'inherit',
      windowsHide: true,
      env: { ...process.env, FILTER_BRANCH_SQUELCH_WARNING: '1' },
    })
    if (result.status !== 0) throw new Error(`git filter-branch exited ${result.status}`)
    const tip = git(repo, ['rev-parse', branch]).stdout.trim()
    console.log(`rewritten: ${branch} -> ${tip.slice(0, 12)}`)
    const history = git(repo, ['log', '-p', `${base}..${branch}`]).stdout
    const findings = scanText('<stdin>', history)
    if (findings.length > 0) {
      for (const finding of findings.slice(0, 40)) {
        console.log(`${finding.severity.toUpperCase().padEnd(8)} ${finding.id.padEnd(18)} line ${finding.line}  ${finding.value}`)
      }
      throw new Error(`${findings.length} finding(s) remain in the rewritten history`)
    }
    console.log('rewritten history scans clean')
  } finally {
    await rm(scratch, { recursive: true, force: true })
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  if (args.help === true) {
    console.log(HELP)
    return
  }
  const repo = resolve(args.repo ?? '.')
  if (args.base === undefined) throw new RewriteUsageError('--base is required')
  const branch = args.branch ?? git(repo, ['rev-parse', '--abbrev-ref', 'HEAD']).stdout.trim()
  const maps = await loadRules(args.rules)
  if (maps.length === 0 && args['author-email'].length === 0) throw new RewriteUsageError('nothing to do: pass --rules and/or --author-email')
  const emailPairs = parseEmailPairs(args['author-email'])
  git(repo, ['cat-file', '-e', `${args.base}^{commit}`])
  requireClean(repo)
  if (args['dry-run'] === true || args.yes !== true) {
    await dryRun(repo, branch, maps, args['keep-temp'])
    if (args.yes !== true) console.log('no rewrite performed; re-run with --yes after the dry run is clean')
    return
  }
  await rewrite(repo, args.base, branch, maps, emailPairs)
  console.log('note: refs/original/* keeps the pre-rewrite refs; delete it once the push is verified')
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
