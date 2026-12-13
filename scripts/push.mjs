#!/usr/bin/env node
/**
 * Push a local ref to GitHub over HTTPS without the `gh` CLI, with the three
 * things that break by hand on a restricted network:
 *
 *   1. TLS: on Windows the sandbox needs `http.sslBackend=openssl` and Git's own
 *      ca-bundle, or the connection dies in the TLS handshake.
 *   2. Auth: the token goes into an `http.extraHeader` built in this process,
 *      never into the remote URL, never onto disk, never into the output.
 *   3. Flaky connections: `Could not connect to github.com:443` /
 *      `unexpected disconnect` are retried with exponential backoff, so a push
 *      is not abandoned after the first reset.
 *
 * After pushing it reads the remote ref back with `git ls-remote` and compares
 * it to the local SHA, so a "success" is verified instead of assumed.
 *
 * CLI:
 *   node scripts/push.mjs --repo owner/name --ref main:main
 *   node scripts/push.mjs --repo owner/name --ref phase-0:phase-0 --lease phase-0:<old-sha>
 *   node scripts/push.mjs --repo owner/name --tag v1.1.0
 *   node scripts/push.mjs --repo owner/name --ref main:main --dry-run
 *
 * Token: GH_TOKEN (repo + workflow scopes). Exit codes: 0 ok, 1 failure, 2 usage.
 */

import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { connect } from 'node:net'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/** Thrown for caller mistakes; the CLI maps it to exit code 2. */
export class UsageError extends Error {}

const HELP = `Push local refs to GitHub over HTTPS (no gh CLI).

  --repo owner/name        repository slug (required unless --url)
  --url <git-url>          full HTTPS URL, overrides --repo
  --ref <src>:<dst>        refspec to push (repeatable)
  --tag <name>             push refs/tags/<name>:refs/tags/<name>
  --lease <dst>=<sha>      push with --force-with-lease=<dst>:<sha>
  --retries <n>            network retries (default 6)
  --no-probe               skip the TCP reachability probe
  --dry-run                print the git command and env keys, push nothing
  --cwd <path>             repository directory (default: current)

Token: set GH_TOKEN with repo + workflow scopes. It is never printed or persisted.`

const KNOWN = new Set(['repo', 'url', 'ref', 'tag', 'lease', 'retries', 'cwd'])
const FLAGS = new Set(['help', 'dry-run', 'no-probe'])

/**
 * Parse repeatable value options into arrays.
 * @param {string[]} argv
 * @returns {Record<string, unknown> & {_: string[]}}
 */
export function parseArgs(argv) {
  const out = { _: [], ref: [], tag: [], lease: [] }
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i]
    if (!token.startsWith('--')) {
      out._.push(token)
      continue
    }
    const key = token.slice(2)
    if (FLAGS.has(key)) {
      out[key] = true
      continue
    }
    if (!KNOWN.has(key)) throw new UsageError(`unknown option --${key}`)
    const value = argv[i + 1]
    if (value === undefined || value.startsWith('--')) throw new UsageError(`--${key} needs a value`)
    if (['ref', 'tag', 'lease'].includes(key)) out[key].push(value)
    else out[key] = value
    i++
  }
  return out
}

/**
 * Split a `<src>:<dst>` refspec; a bare name means "same name on both sides".
 * @param {string} raw
 * @returns {{src: string, dst: string}}
 */
export function splitRefspec(raw) {
  const value = raw.trim()
  if (value.length === 0) throw new UsageError('empty refspec')
  const index = value.indexOf(':')
  const src = index === -1 ? value : value.slice(0, index)
  const dst = index === -1 ? src : value.slice(index + 1)
  if (src.length === 0 || dst.length === 0) throw new UsageError(`invalid refspec: ${raw}`)
  return { src, dst }
}

/**
 * Split a `<dst>=<sha>` lease pair.
 * @param {string} raw
 * @returns {{ref: string, sha: string}}
 */
export function splitLease(raw) {
  // Accept both `ref=sha` (documented) and `ref:sha` (what people type), but
  // split on the last separator so refs containing a slash stay intact.
  const index = Math.max(raw.lastIndexOf('='), raw.lastIndexOf(':'))
  if (index <= 0) throw new UsageError(`invalid lease, expected <ref>=<sha>: ${raw}`)
  return { ref: raw.slice(0, index), sha: raw.slice(index + 1) }
}

/** Network failures worth retrying; anything else fails fast. */
export const RETRYABLE = /(could not connect|connection was reset|connection reset|unexpected disconnect|recv failure|rpc failed|timed out|failed to connect|early eof|ssl_error|503|502|504)/iu

/**
 * @param {string} stderr combined stderr of the failed push
 * @returns {boolean}
 */
export function isRetryable(stderr) {
  return RETRYABLE.test(stderr)
}

/**
 * Full ref names a bare destination may refer to. `git ls-remote <url> main`
 * matches nothing (the remote ref is `refs/heads/main`), which made the
 * read-back verification report a false mismatch right after a successful push.
 * @param {string} dst
 * @returns {string[]}
 */
export function refCandidates(dst) {
  if (dst.startsWith('refs/')) return [dst]
  return [`refs/heads/${dst}`, `refs/tags/${dst}`]
}

/**
 * Build the environment that carries TLS and authentication to git.
 * The token is only used to build the header value; it is not logged.
 * @param {NodeJS.ProcessEnv} base
 * @param {string} token
 * @param {string} platform
 * @param {string} caInfo path to a ca bundle (may be empty on non-Windows)
 * @returns {NodeJS.ProcessEnv}
 */
export function buildGitEnv(base, token, platform, caInfo) {
  const env = { ...base, GIT_TERMINAL_PROMPT: '0' }
  const header = `Authorization: Basic ${Buffer.from(`x-access-token:${token}`, 'utf8').toString('base64')}`
  const pairs = [['http.extraHeader', header]]
  if (platform === 'win32' && caInfo.length > 0) {
    pairs.unshift(['http.sslBackend', 'openssl'], ['http.sslCAInfo', caInfo])
  }
  env.GIT_CONFIG_COUNT = String(pairs.length)
  pairs.forEach(([key, value], index) => {
    env[`GIT_CONFIG_KEY_${index}`] = key
    env[`GIT_CONFIG_VALUE_${index}`] = value
  })
  return env
}

/** Candidate ca bundles installed by Git for Windows. */
export function caCandidates() {
  return [
    'C:/Program Files/Git/ucrt64/etc/ssl/certs/ca-bundle.crt',
    'C:/Program Files/Git/mingw64/etc/ssl/certs/ca-bundle.crt',
    'C:/Program Files/Git/mingw64/ssl/certs/ca-bundle.crt',
  ]
}

/**
 * Pick a readable ca bundle, honoring GIT_SSL_CAINFO.
 * @param {NodeJS.ProcessEnv} env
 * @returns {string}
 */
export function resolveCaInfo(env) {
  if (env.GIT_SSL_CAINFO !== undefined && env.GIT_SSL_CAINFO.length > 0) return env.GIT_SSL_CAINFO
  return caCandidates().find(candidate => existsSync(candidate)) ?? ''
}

/**
 * TCP probe used to fail fast with a clear message when github.com is not
 * reachable at all; the push itself retries anyway.
 * @param {string} host
 * @param {number} port
 * @param {number} timeoutMs
 * @returns {Promise<boolean>}
 */
export function probe(host, port, timeoutMs = 5000) {
  return new Promise(resolvePromise => {
    const socket = connect({ host, port })
    const done = value => {
      socket.destroy()
      resolvePromise(value)
    }
    socket.setTimeout(timeoutMs, () => done(false))
    socket.once('connect', () => done(true))
    socket.once('error', () => done(false))
  })
}

function fail(message) {
  throw new Error(message)
}

async function run() {
  const args = parseArgs(process.argv.slice(2))
  if (args.help === true) {
    console.log(HELP)
    return
  }
  const repo = typeof args.repo === 'string' ? args.repo : undefined
  const url = typeof args.url === 'string'
    ? args.url
    : repo !== undefined ? `https://github.com/${repo}.git` : undefined
  if (url === undefined) throw new UsageError('pass --repo owner/name or --url')
  const refspecs = [...args.ref, ...args.tag.map(name => `refs/tags/${name}:refs/tags/${name}`)]
  if (refspecs.length === 0) throw new UsageError('pass at least one --ref or --tag')
  const cwd = typeof args.cwd === 'string' ? args.cwd : process.cwd()
  const retries = args.retries === undefined ? 6 : Number(args.retries)
  if (!Number.isInteger(retries) || retries < 1) throw new UsageError('--retries must be a positive integer')
  const pushArgs = ['push']
  for (const raw of args.lease) {
    const lease = splitLease(raw)
    pushArgs.push(`--force-with-lease=${lease.ref}:${lease.sha}`)
  }
  pushArgs.push(url, ...refspecs)

  if (args['dry-run'] === true) {
    console.log(`git ${pushArgs.join(' ')}`)
    console.log(`cwd: ${cwd} | retries: ${retries} | auth header: present`)
    return
  }

  const token = process.env.GH_TOKEN ?? ''
  if (token.length === 0) throw new UsageError('GH_TOKEN is not set')
  const platform = process.platform
  const env = buildGitEnv(process.env, token, platform, platform === 'win32' ? resolveCaInfo(process.env) : '')

  if (args['no-probe'] !== true) {
    const reachable = await probe('github.com', 443)
    if (!reachable) console.error('warning: github.com:443 did not answer the TCP probe; retrying anyway')
  }

  let lastError = ''
  for (let attempt = 1; attempt <= retries; attempt++) {
    const result = spawnSync('git', pushArgs, { cwd, env, encoding: 'utf8', windowsHide: true })
    if (result.status === 0) {
      const output = `${result.stdout ?? ''}${result.stderr ?? ''}`.trim()
      console.log(output)
      await verifyRemote({ url, cwd, env, refspecs })
      return
    }
    lastError = `${result.stderr ?? ''}${result.stdout ?? ''}`.trim()
    if (!isRetryable(lastError)) fail(`push failed (not retryable):\n${lastError}`)
    if (attempt === retries) break
    const waitMs = Math.min(30_000, 3000 * 2 ** (attempt - 1))
    console.error(`attempt ${attempt}/${retries} failed (network); retrying in ${Math.round(waitMs / 1000)}s`)
    await new Promise(resolvePromise => setTimeout(resolvePromise, waitMs))
  }
  fail(`push failed after ${retries} attempts:\n${lastError}`)
}

async function verifyRemote({ url, cwd, env, refspecs }) {
  const refs = refspecs.map(raw => splitRefspec(raw).dst)
  const local = refs.map(ref => spawnSync('git', ['rev-parse', ref], { cwd, encoding: 'utf8' }).stdout.trim())
  const candidates = refs.map(refCandidates)
  const remote = spawnSync('git', ['ls-remote', url, ...candidates.flat()], { cwd, env, encoding: 'utf8' })
  if (remote.status !== 0) {
    console.error('warning: push succeeded but the remote ref could not be read back')
    return
  }
  const lines = (remote.stdout ?? '').trim().split('\n').filter(Boolean)
  const map = new Map(lines.map(line => {
    const [sha, ref] = line.split(/\s+/u)
    return [ref, sha]
  }))
  for (let index = 0; index < refs.length; index++) {
    const remoteSha = candidates[index].map(candidate => map.get(candidate)).find(Boolean) ?? ''
    const localSha = local[index]
    const ok = remoteSha.length > 0 && remoteSha === localSha
    const shownRemote = remoteSha.length > 0 ? remoteSha.slice(0, 7) : '(missing)'
    console.log(`${ok ? 'verified' : 'MISMATCH'} ${refs[index]} remote=${shownRemote} local=${localSha.slice(0, 7)}`)
    if (!ok) fail(`remote ${refs[index]} does not match the local commit`)
  }
}

const invokedDirectly = process.argv[1] !== undefined
  && resolve(process.argv[1]) === fileURLToPath(import.meta.url)

if (invokedDirectly) {
  try {
    await run()
  } catch (error) {
    console.error(`error: ${error.message}`)
    process.exit(error instanceof UsageError ? 2 : 1)
  }
}
