import test from 'node:test'
import assert from 'node:assert/strict'

import { scanText, formatFindings } from '../scripts/scan-tree.mjs'

/**
 * Fixtures are assembled at runtime on purpose: writing a full token or a real
 * home path into this file would make the repository's own sanitization job
 * fail, and would be indistinguishable from a leaked credential.
 */
const token = `gh${'p'}_${'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8'}`
const windowsPath = `C:${'\\'}Users${'\\'}${'Somebody'}${'\\'}project`
const posixPath = `/${'home'}/${'somebody'}/.ssh`
const secretLine = `${'pass'}${'word'}${': '}${'hunter2hunter2'}`

test('detects a GitHub token', () => {
  const findings = scanText('fixture.txt', `token = "${token}"`)
  assert.equal(findings.length, 1)
  assert.equal(findings[0].id, 'github-token')
  assert.equal(findings[0].severity, 'critical')
  assert.equal(findings[0].line, 1)
})

test('detects a Windows user profile path', () => {
  const findings = scanText('fixture.txt', `cache = "${windowsPath}"`)
  assert.ok(findings.some(f => f.id === 'windows-user-path'))
})

test('detects a POSIX home path', () => {
  const findings = scanText('fixture.txt', `--config ${posixPath}`)
  assert.ok(findings.some(f => f.id === 'posix-user-path'))
})

test('detects an assigned secret', () => {
  const findings = scanText('fixture.txt', secretLine)
  assert.ok(findings.some(f => f.id === 'assigned-secret'))
})

test('accepts documented placeholders', () => {
  const text = [
    'storeDir: <DSH_HOME>/store-name',
    'repo: <repo>',
    'path: C:/Users/<user>/AppData',
    'mail: someone@users.noreply.github.com',
    'url: http://127.0.0.1:49577',
  ].join('\n')
  assert.deepEqual(scanText('fixture.md', text), [])
})

test('accepts runtime-built fixture markers', () => {
  assert.deepEqual(scanText('fixture.ts', 'const key = "x".repeat(32) // placeholder'), [])
})

test('reports caller-supplied private names', () => {
  const findings = scanText('fixture.md', 'provider: acme-internal-route', ['acme-internal-route'])
  assert.equal(findings.length, 1)
  assert.equal(findings[0].id, 'private-name')
  assert.equal(findings[0].severity, 'high')
})

test('reports the line number of each finding', () => {
  const findings = scanText('fixture.txt', ['clean line', 'clean line', `token "${token}"`].join('\n'))
  assert.equal(findings[0].line, 3)
})

test('orders critical findings before medium ones', () => {
  const findings = scanText('fixture.txt', ['a@b.example.org', 'x', `"${token}"`].join('\n'))
  const rendered = formatFindings(findings).split('\n')
  assert.match(rendered[0], /^CRITICAL/u)
})

test('ignores empty input', () => {
  assert.deepEqual(scanText('fixture.txt', ''), [])
})
