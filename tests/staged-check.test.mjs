import test from 'node:test'
import assert from 'node:assert/strict'

import {
  parseAllow,
  normalizePath,
  matchesPattern,
  checkStaged,
  formatReport,
  parseArgs,
  UsageError,
} from '../scripts/staged-check.mjs'

const allow = parseAllow(`
# publishing whitelist
README.md
LICENSE
docs/
scripts/
!docs/internal.md
`)

test('parses comments, includes and exclusions', () => {
  assert.deepEqual(allow.include, ['README.md', 'LICENSE', 'docs/', 'scripts/'])
  assert.deepEqual(allow.exclude, ['docs/internal.md'])
})

test('normalizes separators and leading ./', () => {
  assert.equal(normalizePath('docs\\a.md'), 'docs/a.md')
  assert.equal(normalizePath('./README.md'), 'README.md')
})

test('a trailing slash means the directory and everything under it', () => {
  assert.equal(matchesPattern('docs/', 'docs/a.md'), true)
  assert.equal(matchesPattern('docs/', 'docs/deep/b.md'), true)
  assert.equal(matchesPattern('docs/', 'docsx/a.md'), false)
  assert.equal(matchesPattern('README.md', 'README.md'), true)
  assert.equal(matchesPattern('README.md', 'README.zh.md'), false)
})

test('a staged list inside the whitelist passes', () => {
  const result = checkStaged(['README.md', 'LICENSE', 'docs/a.md', 'scripts/x.mjs'], allow)
  assert.equal(result.ok, true)
  assert.equal(result.files.length, 4)
  assert.deepEqual(result.extras, [])
})

test('an orphan branch that keeps the base index fails loudly', () => {
  // This is the exact failure mode: every file of the base commit stays staged.
  const result = checkStaged(['README.md', '.env', 'INTERNAL.md'], allow)
  assert.equal(result.ok, false)
  assert.deepEqual(result.extras, ['.env', 'INTERNAL.md'])
  assert.match(formatReport(result), /would be published/u)
  assert.match(formatReport(result), /\+ \.env/u)
})

test('exclusions win over includes', () => {
  const result = checkStaged(['docs/internal.md'], allow)
  assert.equal(result.ok, false)
  assert.deepEqual(result.extras, ['docs/internal.md'])
})

test('a whitelist entry that matches nothing is reported as a likely typo', () => {
  const result = checkStaged(['README.md'], allow)
  assert.equal(result.ok, false)
  assert.ok(result.unused.includes('docs/'))
  assert.match(formatReport(result), /likely a typo/u)
})

test('rejects unknown or incomplete options', () => {
  assert.throws(() => parseArgs(['--staged']), UsageError)
  assert.deepEqual(parseArgs(['--staged', 'a.txt', '--allow', 'b.txt']), {
    _: [],
    staged: 'a.txt',
    allow: 'b.txt',
  })
  assert.equal(parseArgs(['--stdin', '--allow', 'b.txt']).stdin, true)
})
