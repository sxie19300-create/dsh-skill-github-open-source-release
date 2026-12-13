import test from 'node:test'
import assert from 'node:assert/strict'

import { sanitizeText, parseMaps, validateRules, UsageError } from '../scripts/sanitize-tree.mjs'

test('applies maps in order so longer paths win over prefixes', () => {
  const maps = [
    ['D:\\work\\my-repo\\packages\\app', '<app>'],
    ['D:\\work\\my-repo', '<repo>'],
  ]
  assert.equal(sanitizeText('cd D:\\work\\my-repo\\packages\\app; cd D:\\work\\my-repo', maps), 'cd <app>; cd <repo>')
})

test('replaces every occurrence of a Windows profile path', () => {
  const text = 'a C:\\Users\\me\\x b C:\\Users\\me\\y'
  assert.equal(sanitizeText(text, [['C:\\Users\\me', 'C:\\Users\\<user>']]), 'a C:\\Users\\<user>\\x b C:\\Users\\<user>\\y')
})

test('leaves text without matches untouched', () => {
  assert.equal(sanitizeText('nothing here', [['x', 'y']]), 'nothing here')
})

test('parses old=new pairs and keeps equals signs in the value', () => {
  assert.deepEqual(parseMaps(['a=b=c']), [['a', 'b=c']])
  assert.throws(() => parseMaps(['noequals']), UsageError)
})

test('validates rules files in both accepted shapes', () => {
  assert.deepEqual(validateRules([['a', 'b']]), [['a', 'b']])
  assert.deepEqual(validateRules({ maps: [['a', 'b']] }), [['a', 'b']])
  assert.throws(() => validateRules({ maps: [['a']] }), UsageError)
  assert.throws(() => validateRules({ maps: [[1, 2]] }), UsageError)
  assert.throws(() => validateRules({}), UsageError)
  assert.throws(() => validateRules([['', 'b']]), UsageError)
})
