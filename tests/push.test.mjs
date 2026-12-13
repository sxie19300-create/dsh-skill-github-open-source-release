import test from 'node:test'
import assert from 'node:assert/strict'

import {
  parseArgs,
  splitRefspec,
  splitLease,
  isRetryable,
  buildGitEnv,
  resolveCaInfo,
  refCandidates,
  UsageError,
} from '../scripts/push.mjs'

test('parses repeatable refspecs, tags and leases', () => {
  const args = parseArgs([
    '--repo', 'owner/name',
    '--ref', 'main:main',
    '--ref', 'phase-0:refs/heads/phase-0',
    '--tag', 'v1.1.0',
    '--lease', 'phase-0=abc1234',
    '--retries', '3',
  ])
  assert.deepEqual(args.ref, ['main:main', 'phase-0:refs/heads/phase-0'])
  assert.deepEqual(args.tag, ['v1.1.0'])
  assert.deepEqual(args.lease, ['phase-0=abc1234'])
  assert.equal(args.retries, '3')
})

test('rejects unknown options and missing values', () => {
  assert.throws(() => parseArgs(['--nope', 'x']), UsageError)
  assert.throws(() => parseArgs(['--repo']), UsageError)
})

test('splits refspecs and defaults a bare name to both sides', () => {
  assert.deepEqual(splitRefspec('main'), { src: 'main', dst: 'main' })
  assert.deepEqual(splitRefspec('a:b'), { src: 'a', dst: 'b' })
  assert.throws(() => splitRefspec(':b'), UsageError)
  assert.throws(() => splitRefspec('a:'), UsageError)
})

test('splits leases on the last equals sign', () => {
  assert.deepEqual(splitLease('phase-0=abc'), { ref: 'phase-0', sha: 'abc' })
  assert.deepEqual(splitLease('phase-0:abc'), { ref: 'phase-0', sha: 'abc' })
  assert.throws(() => splitLease('no-equals'), UsageError)
})

test('classifies network failures as retryable and git errors as terminal', () => {
  assert.equal(isRetryable('fatal: unable to access: Could not connect to github.com:443'), true)
  assert.equal(isRetryable('send-pack: unexpected disconnect while reading sideband packet'), true)
  assert.equal(isRetryable('error: RPC failed; curl 28 Failed to connect'), true)
  assert.equal(isRetryable('remote: Permission to owner/repo.git denied'), false)
  assert.equal(isRetryable('! [rejected] main -> main (non-fast-forward)'), false)
})

test('builds a git environment with TLS and a bearer header, never a token in a URL', () => {
  const env = buildGitEnv({ PATH: 'x' }, 'demo', 'win32', 'C:/ca.crt')
  assert.equal(env.GIT_TERMINAL_PROMPT, '0')
  assert.equal(env.GIT_CONFIG_COUNT, '3')
  assert.equal(env.GIT_CONFIG_KEY_0, 'http.sslBackend')
  assert.equal(env.GIT_CONFIG_KEY_1, 'http.sslCAInfo')
  assert.equal(env.GIT_CONFIG_KEY_2, 'http.extraHeader')
  const header = env.GIT_CONFIG_VALUE_2
  assert.match(header, /^Authorization: Basic /u)
  assert.equal(Buffer.from(header.split(' ').pop(), 'base64').toString('utf8'), 'x-access-token:demo')
  assert.equal(JSON.stringify(env).includes('https://'), false)
})

test('skips the openssl backend on non-Windows platforms', () => {
  const env = buildGitEnv({}, 'token', 'linux', '')
  assert.equal(env.GIT_CONFIG_COUNT, '1')
  assert.equal(env.GIT_CONFIG_KEY_0, 'http.extraHeader')
})

test('honors GIT_SSL_CAINFO when choosing the ca bundle', () => {
  assert.equal(resolveCaInfo({ GIT_SSL_CAINFO: 'C:/custom.pem' }), 'C:/custom.pem')
})

test('expands a bare destination to the full remote refs it may refer to', () => {
  // Regression: `git ls-remote <url> main` returns nothing, so verification
  // reported a mismatch immediately after a successful push.
  assert.deepEqual(refCandidates('main'), ['refs/heads/main', 'refs/tags/main'])
  assert.deepEqual(refCandidates('refs/tags/v1.0.0'), ['refs/tags/v1.0.0'])
})
