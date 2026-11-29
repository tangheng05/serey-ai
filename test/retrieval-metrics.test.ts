import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dedupe, percentile, recallAtK, reciprocalRank } from '../src/knowledge/retrieval-metrics.ts'

test('recallAtK counts expected ids inside the top k', () => {
  assert.equal(recallAtK(['a', 'b', 'c', 'd'], ['c'], 3), 1)
  assert.equal(recallAtK(['a', 'b', 'c', 'd'], ['d'], 3), 0)
  assert.equal(recallAtK(['a', 'b', 'c'], ['a', 'z'], 3), 0.5)
})

test('recallAtK ignores duplicate ranks and handles short or empty lists', () => {
  assert.equal(recallAtK(['a', 'a', 'a'], ['a', 'b'], 3), 0.5)
  assert.equal(recallAtK(['a'], ['a'], 3), 1)
  assert.equal(recallAtK([], ['a'], 3), 0)
  assert.equal(recallAtK(['a'], [], 3), 0)
  assert.equal(recallAtK(['a'], ['a'], 0), 0)
})

test('reciprocalRank uses the first expected hit', () => {
  assert.equal(reciprocalRank(['a', 'b', 'c'], ['a']), 1)
  assert.equal(reciprocalRank(['a', 'b', 'c'], ['c', 'b']), 0.5)
  assert.equal(reciprocalRank(['a', 'b', 'c'], ['z']), 0)
  assert.equal(reciprocalRank([], ['a']), 0)
})

test('percentile uses nearest rank and does not mutate input', () => {
  const values = [5, 1, 4, 2, 3]
  assert.equal(percentile(values, 50), 3)
  assert.equal(percentile(values, 95), 5)
  assert.equal(percentile(values, 100), 5)
  assert.equal(percentile(values, 0), 1)
  assert.deepEqual(values, [5, 1, 4, 2, 3])
  assert.equal(percentile([7], 95), 7)
  assert.equal(percentile(Array.from({ length: 20 }, (_, i) => i + 1), 95), 19)
})

test('percentile of nothing is NaN', () => {
  assert.ok(Number.isNaN(percentile([], 50)))
})

test('dedupe keeps the first (best) occurrence', () => {
  assert.deepEqual(dedupe(['a', 'b', 'a', 'c', 'b']), ['a', 'b', 'c'])
})
