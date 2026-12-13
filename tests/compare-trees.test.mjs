import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { normalizeText, compareTrees } from '../scripts/compare-trees.mjs'

test('normalizes a BOM and line endings before comparing', () => {
  assert.equal(normalizeText('\uFEFFa\r\nb\rc\n'), 'a\nb\nc\n')
})

async function withTwoTrees(body) {
  const root = await mkdtemp(join(tmpdir(), 'compare-trees-'))
  const a = join(root, 'a')
  const b = join(root, 'b')
  await mkdir(a)
  await mkdir(b)
  try {
    await body(a, b)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
}

test('reports only CRLF/BOM differences as equal', async () => {
  await withTwoTrees(async (a, b) => {
    await writeFile(join(a, 'readme.md'), 'line one\r\nline two\r\n', 'utf8')
    await writeFile(join(b, 'readme.md'), '\uFEFFline one\nline two\n', 'utf8')
    const result = await compareTrees(a, b)
    assert.deepEqual(result.textDiff, [])
    assert.equal(result.same, 1)
  })
})

test('reports real content differences, missing files and binary differences', async () => {
  await withTwoTrees(async (a, b) => {
    await writeFile(join(a, 'same.js'), 'const x = 1\n', 'utf8')
    await writeFile(join(b, 'same.js'), 'const x = 1\r\n', 'utf8')
    await writeFile(join(a, 'old.js'), 'old\n', 'utf8')
    await writeFile(join(b, 'new.js'), 'new\n', 'utf8')
    await writeFile(join(a, 'changed.md'), 'A\n', 'utf8')
    await writeFile(join(b, 'changed.md'), 'B\n', 'utf8')
    await writeFile(join(a, 'logo.png'), Buffer.from([1, 2, 3]))
    await writeFile(join(b, 'logo.png'), Buffer.from([1, 2, 4]))
    const result = await compareTrees(a, b)
    assert.deepEqual(result.onlyA, ['old.js'])
    assert.deepEqual(result.onlyB, ['new.js'])
    assert.deepEqual(result.textDiff, ['changed.md'])
    assert.deepEqual(result.binaryDiff, ['logo.png'])
    assert.equal(result.same, 1)
  })
})

test('honors directory exclusions', async () => {
  await withTwoTrees(async (a, b) => {
    await mkdir(join(a, 'node_modules'))
    await writeFile(join(a, 'node_modules', 'dep.js'), 'x\n', 'utf8')
    await writeFile(join(a, 'main.js'), 'x\n', 'utf8')
    await writeFile(join(b, 'main.js'), 'x\n', 'utf8')
    const result = await compareTrees(a, b, { exclude: ['node_modules'] })
    assert.deepEqual(result.onlyB, [])
    assert.deepEqual(result.onlyA, [])
    assert.equal(result.same, 1)
  })
})
