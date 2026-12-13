#!/usr/bin/env node
/**
 * GitHub REST helper for publishing a repository without the `gh` CLI.
 *
 * The token is read from GH_TOKEN only. It is never written to disk, never
 * placed in a git remote URL, and never printed.
 *
 * CLI:
 *   node gh-api.mjs whoami
 *   node gh-api.mjs repo-info       --repo owner/name
 *   node gh-api.mjs create-repo     --name repo [--description "..."] [--topics a,b] [--private] [--owner org] [--dry-run]
 *   node gh-api.mjs set-topics      --repo owner/name --topics a,b,c
 *   node gh-api.mjs create-release  --repo owner/name --tag v1.0.0 [--name "v1.0.0"] --body-file body.md [--target sha] [--draft] [--dry-run]
 *   node gh-api.mjs patch-release   --repo owner/name --tag v1.0.0 [--body-file body.md] [--replace-sha "old new"]
 *   node gh-api.mjs watch-ci        --repo owner/name [--sha 1234abc] [--timeout-min 15]
 *   node gh-api.mjs verify          --repo owner/name [--badges url,url]
 *   node gh-api.mjs branches        --repo owner/name
 *   node gh-api.mjs delete-branch   --repo owner/name --branch name --yes
 *
 * Exit codes: 0 success, 1 failure, 2 usage error or missing token.
 */

import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const API = 'https://api.github.com'

/** Thrown for caller mistakes; the CLI maps it to exit code 2. */
export class UsageError extends Error {}

const FLAGS = new Set(['help', 'private', 'draft', 'dry-run', 'yes'])
const KNOWN = new Set([
  'repo', 'name', 'description', 'topics', 'owner', 'tag', 'body-file', 'target',
  'replace-sha', 'timeout-min', 'badges', 'sha', 'branch',
])

/**
 * Parse `--flag value` and `--flag` arguments.
 * @param {string[]} argv
 * @returns {Record<string, unknown> & {_: string[]}}
 */
export function parseArgs(argv) {
  const out = { _: [] }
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
    out[key] = value
    i++
  }
  return out
}

/**
 * Split a comma-separated topic list.
 * @param {string | undefined} raw
 * @returns {string[]}
 */
export function topicsOf(raw) {
  if (raw === undefined) return []
  return raw.split(',').map(t => t.trim()).filter(Boolean)
}

/**
 * Validate an `owner/name` repository slug.
 * @param {string | undefined} repo
 * @returns {string}
 */
export function requireRepo(repo) {
  if (repo === undefined || repo.split('/').length !== 2) throw new UsageError('--repo owner/name is required')
  return repo
}

/**
 * Build the repository-creation payload (pure; used by `--dry-run` and tests).
 * @param {Record<string, unknown>} args
 */
export function repoPayload(args) {
  if (typeof args.name !== 'string' || args.name.length === 0) throw new UsageError('--name is required')
  return {
    name: args.name,
    description: args.description ?? '',
    private: args.private === true,
    has_issues: true,
    has_projects: false,
    has_wiki: false,
    has_discussions: false,
    auto_init: false,
  }
}

/**
 * Build the release payload (pure; used by `--dry-run` and tests).
 * @param {Record<string, unknown>} args
 * @param {string} body
 */
export function releasePayload(args, body) {
  if (typeof args.tag !== 'string' || args.tag.length === 0) throw new UsageError('--tag is required')
  const payload = {
    tag_name: args.tag,
    name: args.name ?? args.tag,
    body,
    draft: args.draft === true,
    prerelease: false,
    generate_release_notes: false,
  }
  if (args.target) payload.target_commitish = args.target
  return payload
}

function tokenOf() {
  const token = process.env.GH_TOKEN ?? process.env.GITHUB_TOKEN ?? ''
  if (token.length === 0) throw new UsageError('GH_TOKEN is not set')
  return token
}

async function call(method, path, { body, accept = 'application/vnd.github+json', raw = false } = {}) {
  const headers = {
    authorization: `Bearer ${tokenOf()}`,
    'user-agent': 'dsh-skill-github-open-source-release',
    accept,
    'x-github-api-version': '2022-11-28',
  }
  if (body !== undefined) headers['content-type'] = 'application/json'
  const response = await fetch(`${API}${path}`, {
    method,
    headers,
    ...body === undefined ? {} : { body: JSON.stringify(body) },
  })
  if (raw) return response
  const text = await response.text()
  let parsed
  try {
    parsed = text.length === 0 ? {} : JSON.parse(text)
  } catch {
    parsed = { raw: text.slice(0, 400) }
  }
  if (!response.ok) {
    const detail = parsed.message ?? parsed.raw ?? 'unknown error'
    throw new Error(`${method} ${path} -> ${response.status}: ${detail}`)
  }
  return parsed
}

async function whoami() {
  const response = await call('GET', '/user', { raw: true })
  const user = await response.json()
  const scopes = response.headers.get('x-oauth-scopes')
  console.log(`login:  ${user.login}`)
  console.log(`name:   ${user.name ?? '(none)'}`)
  console.log(`scopes: ${scopes ?? '(none reported — fine-grained token)'}`)
  if (scopes !== null && !scopes.includes('workflow')) {
    console.log('warning: scope "workflow" is missing; pushing .github/workflows/ will be rejected')
  }
  if (scopes !== null && !scopes.includes('repo')) {
    console.log('warning: scope "repo" is missing; cannot create a repository')
  }
}

async function repoInfo(args) {
  const repo = requireRepo(args.repo)
  const info = await call('GET', `/repos/${repo}`)
  console.log(JSON.stringify({
    full_name: info.full_name,
    private: info.private,
    default_branch: info.default_branch,
    license: info.license?.spdx_id ?? null,
    topics: info.topics ?? [],
    pushed_at: info.pushed_at,
    has_issues: info.has_issues,
  }, null, 2))
}

async function createRepo(args) {
  const payload = repoPayload(args)
  const topics = topicsOf(args.topics)
  if (args['dry-run'] === true) {
    console.log(JSON.stringify({ path: args.owner ? `/orgs/${args.owner}/repos` : '/user/repos', payload, topics }, null, 2))
    return
  }
  const path = args.owner ? `/orgs/${args.owner}/repos` : '/user/repos'
  let repo
  try {
    repo = await call('POST', path, { body: payload })
  } catch (error) {
    if (String(error.message).includes('-> 422')) {
      console.error('422 Name already exists on this account — fetch it with repo-info instead of recreating')
    }
    throw error
  }
  console.log(`created: ${repo.full_name}`)

  if (topics.length > 0) {
    const applied = await call('PUT', `/repos/${repo.full_name}/topics`, { body: { names: topics } })
    console.log(`topics:  ${(applied.names ?? []).join(', ')}`)
  }

  await call('PATCH', `/repos/${repo.full_name}`, {
    body: {
      has_issues: true,
      has_wiki: false,
      has_projects: false,
      allow_squash_merge: true,
      allow_merge_commit: false,
      allow_rebase_merge: true,
      delete_branch_on_merge: true,
    },
  })
  console.log(`clone:   ${repo.clone_url}`)
  console.log(`remote:  git remote add origin ${repo.clone_url}`)
}

async function setTopics(args) {
  const repo = requireRepo(args.repo)
  const topics = topicsOf(args.topics)
  if (topics.length === 0) throw new UsageError('--topics a,b,c is required')
  const applied = await call('PUT', `/repos/${repo}/topics`, { body: { names: topics } })
  console.log(`topics: ${(applied.names ?? []).join(', ')}`)
}

async function readBodyFile(file) {
  if (file === undefined) throw new UsageError('--body-file is required')
  return await readFile(resolve(file), 'utf8')
}

async function createRelease(args) {
  const repo = requireRepo(args.repo)
  const payload = releasePayload(args, await readBodyFile(args['body-file']))
  if (args['dry-run'] === true) {
    console.log(JSON.stringify({ path: `/repos/${repo}/releases`, payload }, null, 2))
    return
  }
  const release = await call('POST', `/repos/${repo}/releases`, { body: payload })
  console.log(`release: ${release.html_url}`)
}

async function patchRelease(args) {
  const repo = requireRepo(args.repo)
  if (typeof args.tag !== 'string') throw new UsageError('--tag is required')
  const release = await call('GET', `/repos/${repo}/releases/tags/${args.tag}`)
  const patch = {}
  if (args['body-file'] !== undefined) patch.body = await readBodyFile(args['body-file'])
  if (args['replace-sha'] !== undefined) {
    const [from, to] = String(args['replace-sha']).split(/\s+/)
    if (from === undefined || to === undefined) throw new UsageError('--replace-sha needs "old new"')
    const current = patch.body ?? release.body ?? ''
    patch.body = current.split(from).join(to)
  }
  if (Object.keys(patch).length === 0) throw new UsageError('nothing to patch: pass --body-file and/or --replace-sha')
  const updated = await call('PATCH', `/repos/${repo}/releases/${release.id}`, { body: patch })
  console.log(`patched: ${updated.html_url}`)
}

const sleep = ms => new Promise(resolvePromise => setTimeout(resolvePromise, ms))

async function watchCi(args) {
  const repo = requireRepo(args.repo)
  const wanted = typeof args.sha === 'string' ? args.sha : undefined
  const deadline = Date.now() + Number(args['timeout-min'] ?? 15) * 60_000
  while (Date.now() < deadline) {
    const runs = await call('GET', `/repos/${repo}/actions/runs?per_page=10`)
    const run = (runs.workflow_runs ?? []).find(r => wanted === undefined || r.head_sha.startsWith(wanted))
    if (run === undefined) {
      console.log('no matching workflow run yet')
      await sleep(15_000)
      continue
    }
    console.log(`#${run.run_number} ${run.status} ${run.conclusion ?? ''} ${run.head_sha.slice(0, 7)}`)
    if (run.status === 'completed') {
      if (run.conclusion === 'success') {
        console.log('CI: success')
        return
      }
      console.log(`CI: ${run.conclusion}`)
      const jobs = await call('GET', `/repos/${repo}/actions/runs/${run.id}/jobs`)
      for (const job of jobs.jobs ?? []) {
        console.log(` - ${job.name}: ${job.conclusion}`)
        for (const step of (job.steps ?? []).filter(s => s.conclusion === 'failure')) {
          console.log(`   FAILED STEP: ${step.name}`)
          const logs = await call('GET', `/repos/${repo}/actions/jobs/${job.id}/logs`, { accept: '*/*', raw: true })
          const lines = (await logs.text()).split('\n').map(l => l.replace(/^\S+Z /, ''))
          const interesting = lines.filter(l => /✖|AssertionError|Expected|actual:|expected:|##\[error\]/i.test(l))
          for (const line of interesting.slice(0, 25)) console.log(`     ${line.slice(0, 200)}`)
        }
      }
      throw new Error(`CI ${run.conclusion}`)
    }
    await sleep(15_000)
  }
  throw new Error('timed out waiting for CI')
}

async function verify(args) {
  const repo = requireRepo(args.repo)
  const info = await call('GET', `/repos/${repo}`)
  const branch = info.default_branch
  console.log(`repo:    ${info.html_url}`)
  console.log(`branch:  ${branch} | private: ${info.private} | topics: ${(info.topics ?? []).length}`)
  // Read README through the REST API, not raw.githubusercontent.com: on a
  // restricted network the raw host can answer 404 while the repository is fine,
  // which once produced a false "README missing" warning.
  const readme = await call('GET', `/repos/${repo}/readme`, { raw: true })
  let text = ''
  if (readme.ok) {
    const payload = await readme.json()
    text = Buffer.from(payload.content ?? '', payload.encoding === 'base64' ? 'base64' : 'utf8').toString('utf8')
  }
  const firstLine = text.split('\n').find(l => l.trim().length > 0) ?? '(empty)'
  const mojibake = /鈥|鍙|锛|鐨|锟斤拷/.test(text)
  console.log(`README:  ${readme.ok ? 200 : readme.status} | first line: ${firstLine.slice(0, 60)} | mojibake: ${mojibake}`)
  if (mojibake) console.log('warning: README contains mojibake; check the file encoding before publishing')
  const tags = await call('GET', `/repos/${repo}/tags`)
  console.log(`tags:    ${tags.map(t => `${t.name}@${t.commit.sha.slice(0, 7)}`).join(', ') || '(none)'}`)
  const releases = await call('GET', `/repos/${repo}/releases?per_page=3`)
  for (const release of releases) {
    const body = release.body ?? ''
    const line = body.split('\n').find(l => l.trim().length > 0) ?? ''
    console.log(`release: ${release.tag_name} | ${body.length} body chars | first line: ${line.slice(0, 50)}`)
  }
  for (const badge of topicsOf(args.badges)) {
    const response = await fetch(badge)
    console.log(`badge:   ${response.status} ${badge.slice(0, 70)}`)
  }
}

async function branches(args) {
  const repo = requireRepo(args.repo)
  const list = await call('GET', `/repos/${repo}/branches?per_page=100`)
  for (const branch of list) {
    console.log(`${String(branch.name).padEnd(40)} ${branch.commit.sha.slice(0, 7)} protected=${branch.protected === true}`)
  }
}

const PROTECTED_NAMES = new Set(['main', 'master', 'trunk'])

/**
 * Validate a branch name that is about to be deleted; pure, used by tests.
 * @param {unknown} name
 * @param {string} defaultBranch
 * @returns {string}
 */
export function requireDeletableBranch(name, defaultBranch) {
  if (typeof name !== 'string' || name.length === 0) throw new UsageError('--branch is required')
  if (name === defaultBranch || PROTECTED_NAMES.has(name)) {
    throw new UsageError(`refusing to delete the default branch: ${name}`)
  }
  return name
}

async function deleteBranch(args) {
  const repo = requireRepo(args.repo)
  if (args.yes !== true) throw new UsageError('refusing to delete without --yes')
  const info = await call('GET', `/repos/${repo}`)
  const branch = requireDeletableBranch(args.branch, info.default_branch)
  const detail = await call('GET', `/repos/${repo}/branches/${encodeURIComponent(branch)}`)
  if (detail.protected === true) throw new UsageError(`branch is protected: ${branch}`)
  await call('DELETE', `/repos/${repo}/git/refs/heads/${encodeURIComponent(branch)}`)
  console.log(`deleted: ${branch} (was ${detail.commit.sha.slice(0, 7)})`)
}

export const commands = {
  whoami,
  'repo-info': repoInfo,
  'create-repo': createRepo,
  'set-topics': setTopics,
  'create-release': createRelease,
  'patch-release': patchRelease,
  'watch-ci': watchCi,
  verify,
  branches,
  'delete-branch': deleteBranch,
}

export const HELP = `GitHub REST helper (no gh CLI).

  whoami
  repo-info      --repo owner/name
  create-repo    --name repo [--description "..."] [--topics a,b] [--private] [--owner org] [--dry-run]
  set-topics     --repo owner/name --topics a,b,c
  create-release --repo owner/name --tag v1.0.0 [--name "v1.0.0"] --body-file body.md [--target sha] [--draft] [--dry-run]
  patch-release  --repo owner/name --tag v1.0.0 [--body-file body.md] [--replace-sha "old new"]
  watch-ci       --repo owner/name [--sha 1234abc] [--timeout-min 15]
  verify         --repo owner/name [--badges url,url]
  branches       --repo owner/name
  delete-branch  --repo owner/name --branch name --yes

Token: set GH_TOKEN with repo + workflow scopes. It is never printed or persisted.`

async function main() {
  const args = parseArgs(process.argv.slice(2))
  if (args.help === true || args._.length === 0) {
    console.log(HELP)
    return
  }
  const name = args._[0]
  const handler = commands[name]
  if (handler === undefined) throw new UsageError(`unknown command: ${name}\n\n${HELP}`)
  await handler(args)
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
