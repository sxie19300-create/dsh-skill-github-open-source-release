import test from 'node:test'
import assert from 'node:assert/strict'

import {
  parseArgs,
  topicsOf,
  requireRepo,
  repoPayload,
  releasePayload,
  requireDeletableBranch,
  commands,
  HELP,
  UsageError,
} from '../scripts/gh-api.mjs'

test('parses value options and flags', () => {
  const args = parseArgs(['create-repo', '--name', 'demo', '--private', '--topics', 'a,b'])
  assert.deepEqual(args._, ['create-repo'])
  assert.equal(args.name, 'demo')
  assert.equal(args.private, true)
  assert.equal(args.topics, 'a,b')
})

test('rejects an unknown option instead of ignoring it', () => {
  assert.throws(() => parseArgs(['--nope', 'x']), UsageError)
})

test('rejects a value option without a value', () => {
  assert.throws(() => parseArgs(['--tag']), UsageError)
})

test('splits topics and drops empty entries', () => {
  assert.deepEqual(topicsOf('dsh, dsh-skill,, github'), ['dsh', 'dsh-skill', 'github'])
  assert.deepEqual(topicsOf(undefined), [])
})

test('validates owner/name slugs', () => {
  assert.equal(requireRepo('owner/name'), 'owner/name')
  assert.throws(() => requireRepo('name'), UsageError)
  assert.throws(() => requireRepo(undefined), UsageError)
})

test('builds a repository payload with conservative defaults', () => {
  const payload = repoPayload({ name: 'demo' })
  assert.equal(payload.private, false)
  assert.equal(payload.has_wiki, false)
  assert.equal(payload.has_discussions, false)
  assert.equal(payload.auto_init, false)
  assert.throws(() => repoPayload({}), UsageError)
})

test('builds a release payload that defaults the title to the tag', () => {
  const payload = releasePayload({ tag: 'v1.0.0' }, 'body')
  assert.equal(payload.name, 'v1.0.0')
  assert.equal(payload.draft, false)
  assert.equal(payload.generate_release_notes, false)
  assert.equal(payload.body, 'body')
  assert.equal('target_commitish' in payload, false)
})

test('carries an optional target commit', () => {
  const payload = releasePayload({ tag: 'v1.0.0', target: 'abc1234' }, '')
  assert.equal(payload.target_commitish, 'abc1234')
})

test('exposes every documented command', () => {
  assert.deepEqual(Object.keys(commands).sort(), [
    'branches', 'create-release', 'create-repo', 'delete-branch', 'patch-release',
    'repo-info', 'set-topics', 'verify', 'watch-ci', 'whoami',
  ])
})

test('refuses to delete the default or a trunk branch', () => {
  assert.equal(requireDeletableBranch('phase-0', 'main'), 'phase-0')
  assert.throws(() => requireDeletableBranch('main', 'main'), UsageError)
  assert.throws(() => requireDeletableBranch('master', 'develop'), UsageError)
  assert.throws(() => requireDeletableBranch(undefined, 'main'), UsageError)
})

test('help mentions the token contract', () => {
  assert.match(HELP, /GH_TOKEN/u)
})

test('every option documented in the help text is accepted by the parser', () => {
  // Regression: `--sha` was documented in HELP and used by watch-ci but missing
  // from the known-option table, so the command exited 2 with "unknown option".
  const documented = new Set([...HELP.matchAll(/--([a-z][a-z-]*)/gu)].map(m => m[1]))
  assert.ok(documented.size > 0)
  for (const option of documented) {
    assert.doesNotThrow(() => parseArgs([`--${option}`, 'value']), `--${option} is documented but rejected`)
  }
})
