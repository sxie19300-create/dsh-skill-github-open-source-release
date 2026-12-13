import test from 'node:test'
import assert from 'node:assert/strict'

import { shellQuote, buildEnvFilter } from '../scripts/history-rewrite.mjs'

test('quotes values for the shell snippet used by filter-branch', () => {
  assert.equal(shellQuote('plain'), "'plain'")
  assert.equal(shellQuote("it's"), "'it'\\''s'")
})

test('rewrites both author and committer e-mail for each mapping', () => {
  const snippet = buildEnvFilter([['old@example.com', 'new@users.noreply.github.com']])
  assert.match(snippet, /GIT_AUTHOR_EMAIL/gu)
  assert.match(snippet, /GIT_COMMITTER_EMAIL/gu)
  assert.match(snippet, /'old@example\.com'/gu)
  assert.match(snippet, /'new@users\.noreply\.github\.com'/gu)
  assert.equal(snippet.split('\n').filter(Boolean).length, 2)
})

test('produces an empty snippet when no mappings are given', () => {
  assert.equal(buildEnvFilter([]), '')
})
