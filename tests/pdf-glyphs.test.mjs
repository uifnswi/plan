import assert from 'node:assert/strict'
import test from 'node:test'
import { advancesOf, readGlyphs, runsOf } from '../src/features/library/glyphs.ts'

const font = () => ({ scale: 0.001, vertical: false })
const shown = (text, width = 500) => Array.from(text, (unicode) => ({ unicode, width, isSpace: unicode === ' ' }))
const read = (...ops) => readGlyphs(ops.map(([name]) => name), ops.map(([, ...args]) => args), font)
const starts = (glyphs) => glyphs.map(({ text, x, y }) => [text, +x.toFixed(3), +y.toFixed(3)])
const piece = (str, width, x = 0, y = 0) => ({ str, dir: 'ltr', width, transform: [10, 0, 0, 10, x, y] })

test('glyph positions follow spacing, kerning, matrices and saved state', () => {
  assert.deepEqual(starts(read(
    ['setFont', 'f', 10], ['beginText'], ['setTextMatrix', [1, 0, 0, 1, 100, 50]], ['setCharSpacing', 1], ['setWordSpacing', 2],
    ['showText', [...shown('a b'), -200, ...shown('c')]],
  )), [['a', 100, 50], ['b', 114, 50], ['c', 122, 50]])
  assert.deepEqual(starts(read(
    ['setFont', 'f', 10], ['save'], ['transform', 2, 0, 0, 2, 10, 0], ['beginText'], ['setHScale', 50], ['moveText', 5, 5], ['showText', shown('ab')], ['setLeading', 12], ['nextLine'], ['showText', shown('c')], ['restore'],
    ['paintFormXObjectBegin', [1, 0, 0, 1, 0, 300], null], ['beginText'], ['showText', shown('d')], ['paintFormXObjectEnd'], ['beginText'], ['showText', shown('e')],
  )), [['a', 20, 10], ['b', 25, 10], ['c', 20, -14], ['d', 0, 300], ['e', 0, 0]])
})

test('text pieces are matched to drawn glyphs in order, skipping hidden ones', () => {
  const glyphs = read(['setFont', 'f', 10], ['beginText'], ['moveText', 0, 900], ['showText', shown('ab')], ['setTextMatrix', [1, 0, 0, 1, 0, 0]], ['showText', shown('ab')], ['moveText', 30, 0], ['showText', shown('ﬁ', 800)])
  const [first, second, missing] = advancesOf([piece('a b', 10), piece('fi', 8, 30), piece('zz', 10)], glyphs)
  assert.deepEqual(first, [{ text: 'a', length: 5 }, { text: ' ', length: 0 }, { text: 'b', length: 5 }])
  assert.deepEqual(second, [{ text: 'f', length: 4 }, { text: 'i', length: 4 }])
  assert.equal(missing, null)
  assert.deepEqual(advancesOf([{ ...piece('ab', 10), dir: 'rtl' }, piece('각', 10)], glyphs), [null, null])
})

test('text is split only where the screen font drifts from the drawing', () => {
  const same = Array.from('abcd', (text) => ({ text, length: 5 }))
  assert.equal(runsOf(same, 10, () => 0.5), null)
  const runs = runsOf([...same, { text: '↔', length: 5 }, ...same], 10, (text) => (text === '↔' ? 1 : 0.5))
  assert.deepEqual(runs, [{ text: 'abcd', spacing: 0 }, { text: '↔', spacing: -0.5 }, { text: 'abcd', spacing: 0 }])
})
