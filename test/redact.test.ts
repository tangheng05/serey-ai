import { test } from 'node:test'
import assert from 'node:assert/strict'
import { redact } from '../src/packs/market/redact.ts'

const removed: [string, string][] = [
  ['user@gmail.com', 'user@gmail.com'],
  ['user [at] gmail [dot] com', 'gmail'],
  ['user (at) gmail (dot) com', 'gmail'],
  ['t.me/shopname', 'shopname'],
  ['https://t.me/shop_name', 'shop_name'],
  ['telegram.me/shopname', 'shopname'],
  ['tg://resolve?domain=abcshop', 'abcshop'],
  ['Telegram: shopname', 'shopname'],
  ['@my_shop', 'my_shop'],
  ['wa.me/85512345678', 'wa.me'],
  ['WhatsApp: 012 345 678', '345'],
  ['facebook.com/myshop.page', 'myshop'],
  ['https://www.facebook.com/myshop', 'myshop'],
  ['fb.com/shop', 'fb.com'],
  ['m.me/shop', 'm.me'],
  ['Messenger: myshop', 'myshop'],
  ['instagram.com/shopx', 'shopx'],
  ['tiktok.com/@shopx', 'shopx'],
  ['line.me/ti/p/abc', 'line.me'],
  ['+855 12 345 678', '345'],
  ['+85512345678', '12345678'],
  ['855 12 345 678', '345'],
  ['012345678', '012345678'],
  ['012 345 678', '345'],
  ['012-345-678', '345'],
  ['012.345.678', '345'],
  ['(012) 345 678', '345'],
  ['០១២ ៣៤៥ ៦៧៨', '៣៤៥'],
  ['០១២៣៤៥៦៧៨', '៣៤៥'],
  ['Call 012 345 678 5 pcs left', '345'],
  ['tel012345678', '012345678'],
]
for (const [input, gone] of removed) {
  test(`removes ${input}`, () => {
    const out = redact(`Hello ${input} bye`)
    assert.ok(!out.includes(gone), out)
    assert.match(out, /^Hello /)
    assert.match(out, / bye$|\[removed\]/)
    assert.ok(out.includes('[removed]'), out)
  })
}

const kept = [
  'Sizes 36 37 38 39 40 41',
  'Stock 5 10 15 20 pcs',
  '12.5 13.5 14.5 15.5',
  '0.5 1.0 1.5 2.0 2.5',
  'Date 2024-12-31',
  'Only $1,299.00 today',
  'Model ABC-1234-5678',
  'ISBN 978-0-306-40615-7',
  'Price 4000 5000 6000 KHR',
  'Follow us on Facebook or ask on Telegram, we reply fast.',
  'Visit our shop in Phnom Penh, open 9 to 5.',
]
for (const k of kept) test(`keeps ${k}`, () => assert.equal(redact(k), k))

test('hostile 100k inputs finish quickly', () => {
  const inputs = ['a'.repeat(100_000), '1 '.repeat(50_000), '1.'.repeat(50_000), '<'.repeat(100_000), 'a.'.repeat(50_000), 'a'.repeat(50_000) + ' [at] ', '@'.repeat(100_000), ' '.repeat(100_000) + 'x', 'a@'.repeat(50_000), '('.repeat(100_000), 't.me/'.repeat(20_000)]
  const t = Date.now()
  for (const i of inputs) redact(i)
  assert.ok(Date.now() - t < 2000, `${Date.now() - t}ms`)
})
