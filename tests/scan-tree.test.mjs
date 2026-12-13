import test from 'node:test'
import assert from 'node:assert/strict'

import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { scanText, scanPath, isScannable, formatFindings, isCodeExpression } from '../scripts/scan-tree.mjs'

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

test('an assignment from a reference is code, not a leaked secret', () => {
  // Real case: a local variable named apiKey triggered a HIGH finding and the
  // workaround was renaming source code to satisfy the scanner.
  assert.deepEqual(scanText('fixture.ts', 'const apiKey = this.apiKeyProvider'), [])
  assert.deepEqual(scanText('fixture.ts', 'apiKey: process.env.DSH_API_KEY'), [])
  assert.deepEqual(scanText('fixture.ts', 'secret = loadSecret()'), [])
  assert.equal(isCodeExpression('apiKey = this.apiKeyProvider'), true)
  assert.equal(isCodeExpression(secretLine), false)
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

test('a placeholder elsewhere on the line does not excuse a real home path', () => {
  // Regression: the allowlist used to be line-scoped, so a line that mentioned
  // `<user>` silently accepted a real home path next to it.
  const line = `use <user> here but this one is real: ${windowsPath}`
  assert.ok(scanText('fixture.md', line).some(f => f.id === 'windows-user-path'))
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

async function withTempDir(body) {
  const dir = await mkdtemp(join(tmpdir(), 'scan-tree-'))
  try {
    await body(dir)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

test('scans dotfiles such as .env, where credentials usually live', async () => {
  await withTempDir(async dir => {
    await writeFile(join(dir, '.env'), `API_KEY=${token}\n`, 'utf8')
    const { findings } = await scanPath(dir)
    assert.ok(findings.some(f => f.id === 'github-token'), 'a token in .env must be found')
  })
})

test('scans .npmrc auth tokens', async () => {
  await withTempDir(async dir => {
    await writeFile(join(dir, '.npmrc'), `//registry.npmjs.org/:_authToken=${'a'.repeat(36)}\n`, 'utf8')
    const { findings } = await scanPath(dir)
    assert.ok(findings.some(f => f.id === 'npm-token'))
  })
})

test('scans credential-bearing hidden directories', async () => {
  await withTempDir(async dir => {
    await mkdir(join(dir, '.aws'))
    await writeFile(join(dir, '.aws', 'credentials'), `aws_access_key_id = AKIA${'A'.repeat(16)}\n`, 'utf8')
    const { findings } = await scanPath(dir)
    assert.ok(findings.some(f => f.id === 'aws-key'))
  })
})

test('still skips .git, which is noise rather than content', async () => {
  await withTempDir(async dir => {
    await mkdir(join(dir, '.git'))
    await writeFile(join(dir, '.git', 'config'), `token = ${token}\n`, 'utf8')
    const { findings } = await scanPath(dir)
    assert.deepEqual(findings, [])
  })
})

test('skips a .git file too: a linked worktree stores an absolute path there', async () => {
  await withTempDir(async dir => {
    await writeFile(join(dir, '.git'), `gitdir: ${windowsPath}\n`, 'utf8')
    await writeFile(join(dir, 'clean.md'), '# fine\n', 'utf8')
    const { findings } = await scanPath(dir)
    assert.deepEqual(findings, [])
  })
})

test('reports unreadable or oversized entries instead of silently passing', async () => {
  await withTempDir(async dir => {
    await writeFile(join(dir, 'huge.md'), 'a'.repeat(3 * 1024 * 1024), 'utf8')
    const { findings, skips } = await scanPath(dir)
    assert.equal(skips.length, 1)
    assert.equal(findings.length, 1)
    assert.equal(findings[0].id, 'not-scanned')
    assert.equal(findings[0].line, 0)
  })
})

test('skips binaries without reporting them as unscanned', async () => {
  await withTempDir(async dir => {
    await writeFile(join(dir, 'logo.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]))
    const { findings, skipped } = await scanPath(dir)
    assert.deepEqual(findings, [])
    assert.equal(skipped, undefined)
  })
})

test('isScannable treats dotfiles as text and binary extensions as opaque', () => {
  assert.equal(isScannable('.env'), true)
  assert.equal(isScannable('.env.local'), true)
  assert.equal(isScannable('.pypirc'), true)
  assert.equal(isScannable('.editorconfig'), true)
  assert.equal(isScannable('id_rsa'), true)
  assert.equal(isScannable('cert.pem'), true)
  assert.equal(isScannable('logo.png'), false)
  assert.equal(isScannable('archive.tgz'), false)
})
