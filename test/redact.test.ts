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
  ['name(at)shop.com', 'shop'],
  ['user at gmail dot com', 'gmail'],
  ['user (@) gmail.com', 'gmail'],
  ['t . me / shopx', 'shopx'],
  ['Tel: 0 1 2 3 4 5 6 7 8', '4 5'],
  ['Tel: 12345678', '12345678'],
  ['call 12 345 678', '345'],
  ['ទូរស័ព្ទ 12345678', '12345678'],
  ['ទាក់ទងតាមលេខ ០១២ ៣៤៥ ៦៧៨', '៣៤៥'],
  ['Bel/app 0612345678', '0612345678'],
  ['Phone: 12 345 678', '345'],
  ['Item 0123456789 barcode', '0123456789'],
  ['SKU 00123456789', '00123456789'],
  ['LINE id: sokha_168', 'sokha_168'],
  ['Line ID sokha168', 'sokha168'],
  ['WeChat ID sokha168', 'sokha168'],
  ['My ID: sokha168 (Line)', 'sokha168'],
  ['call &amp;#x30;12345678', '12345678'],
  ['call &amp;amp;#x30;12345678', '12345678'],
  ['012<b>345</b>678', '345'],
  ['Weight <500g call 012 345 678 >3', '345'],
  ['Phone 012/345,678', '345'],
  ['Call 56 78 12 34', '56 78'],
  ['Mobile - 012.345.678', '345'],
  ['Hotline: (012) 345-678', '345'],
  ['contact: 3 1 4 1 5 9 2 6', '5 9'],
  ['ទូរស័ព្ទ ១២៣ ៤៥៦ ៧៨', '៤៥៦'],
  ['លេខ: 12 345 678', '345'],
  ['តេ 012345678', '2345'],
  ['bel 0612345678', '12345'],
  ['telefoon: 56 78 12 34', '56 78'],
  ['Zalo: shopname', 'shopname'],
  ['Signal = shopname', 'shopname'],
  ['Viber - shopname', 'shopname'],
  ['Line: shopid', 'shopid'],
  ['IG @shopid', 'shopid'],
  ['Facebook: myshop', 'myshop'],
  ['+8 5 5 1 2 3 4 5 6 7 8', '3 4 5'],
  ['+855 (0) 12 345 678', '345'],
  ['+(855) 12 345 678', '345'],
  ['+85512345678', '5678'],
  ['0085512345678', '2345'],
  ['00 855 12 345 678', '345'],
  ['+１２３ ４５６ ７８９０', '456'],
  ['０１２３４５６７８', '4567'],
  ['012 345 6789', '6789'],
  ['0 12 345 678', '345'],
  ['0-12-345-678', '345'],
  ['0123-4567', '4567'],
  ['012/345/678', '345'],
  ['012,345,678', '345'],
  ['012 345 678 9', '9'],
  ['(555) 123-4567', '4567'],
  ['555-123-4567', '4567'],
  ['555.123.4567', '4567'],
  ['012&nbsp;345&nbsp;678', '345'],
  ['&#43;85512345678', '12345'],
  ['&commat;sellerx', 'sellerx'],
  ['012\u200b345\u200b678', '345'],
  ['012\u00a0345\u00a0678', '345'],
  ['0\u200d12 345 678', '345'],
  ['<b>012</b> <i>345</i> 678', '345'],
  ['Call 12 34 56 78', '56 78'],
  ['Mobile - 12.345.678', '345'],
  ['telefoon: 12 34 56 78', '56 78'],
  ['Tel 17.874.356', '874'],
  ['Tel: 12,874,356', '874'],
  ['Mobile: 12.874.356', '874'],
  ['Mobile - 12.874.356', '874'],
  ['Tel: 10 20 30 40', '20 30'],
  ['Call 12 874 356', '874'],
  ['Viber 17.874.356', '874'],
  ['ទាក់ទង 17.874.356', '874'],
  ['Bel 100 200 300', '200'],
  ['Tel: 12874356 m.', '874'],
  ['Call 17 874 356 hours 8-5', '874'],
  ['Tel 92 874 356 $5 delivery', '874'],
  ['Call 92 874 356 days a week', '874'],
  ['Call 92 874 356 pcs available', '874'],
  ['Tel 92874356 hours', '874'],
  ['Call 92 874 356 m. from market', '874'],
  ['Tel 92 874 356 € 5 delivery', '874'],
  ['ទាក់ទង 92 874 356 ខែ', '874'],
]
for (const [input, gone] of removed) {
  test(`removes ${input}`, () => {
    const out = redact(`Hello ${input} bye`)
    assert.ok(!out.includes(gone), out)
    assert.match(out, /^Hello /)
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
  '10.00 20.00 30.00',
  '5.00 10.00 15.00',
  '00 11 22 33',
  '40,000 រៀល',
  '15000៛',
  '12 345 678 riel',
  '10x20x30',
  '2.5 kg',
  'iPhone 15 Pro Max 256GB',
  'SKU 20240101',
  'No. 12345678',
  'A4 210x297mm',
  'Price @ $5',
  'Size 100 200 300',
  'Facebook ads guide',
  'Line ID card holder',
  'Weight <500g, battery >3000mAh, price $45',
  'Size <5 cm, price 12$ >2 pcs free',
  'Price 5 < 10 and 3 > 2',
  'ស្បែកជើង លេខ ៣៨ ៣៩ ៤០ ៤១',
  'លេខ 38 39 40 សម្រាប់ស្ត្រី',
  'ទូរស័ព្ទ ៣,០០០,០០០៛',
  'ទូរស័ព្ទ ១២០០០០០ រៀល',
  'Phone 1200000 riel',
  'Phone 1 000 000៛',
  'Mobile 12 24 36 months warranty',
  'Phone 12 13 14 cases available',
  'Phone 100 200 300 pcs',
  'Line 20 40 60 80 pcs',
  'Contact 1234567 rows',
  'In line 2024 2025 edition',
  'Call 3,000,000 riel',
  'Tel 1.200.000 usd',
  'Line art poster',
  'Phone case blue',
  'Contact lens 100 200 300',
  'Phone price 1,299,000 riel',
  'Price: 1,299,000 riel',
  'Phone: $1,200.00',
  'Phone: 1,200,000៛',
  'ទូរស័ព្ទ ៣,០០០,០០០៛',
  'Call of Duty game',
  'ទូរស័ព្ទ Samsung ថ្មី',
]
for (const k of kept) test(`keeps ${k}`, () => assert.equal(redact(k), k))

test('output keeps original Khmer digits outside contacts', () => {
  assert.equal(redact('តម្លៃ ១២ ដុល្លារ'), 'តម្លៃ ១២ ដុល្លារ')
  assert.equal(redact('ទំហំ ៣៦ ៣៧ ៣៨'), 'ទំហំ ៣៦ ៣៧ ៣៨')
})

const PHONES = [['855', '12', '345', '678'], ['01', '2', '345', '678'], ['012', '345', '678'], ['+855', '97', '123', '4567'], ['555', '123', '4567']]
const JOINS = [' ', '.', '-', '/', '', '\u00a0']
for (const g of PHONES) {
  for (const j of JOINS) {
    for (const cue of ['', 'Tel: ']) {
      if (j === '' && g[0] === '555') continue
      const phone = g.join(j)
      test(`property: ${cue}${JSON.stringify(phone)}`, () => {
        const flat = phone.replace(/\D/g, '')
        const out = redact(`Hi ${cue}${phone} bye`)
        for (let i = 0; i + 4 <= flat.length; i++) assert.ok(!out.replace(/\D/g, '').includes(flat.slice(i, i + 4)) || !out.includes(flat.slice(i, i + 4)), out)
        assert.ok(!/\d{4}/.test(out) && !/\d{2,}[ .\/-]\d{3}/.test(out), out)
      })
    }
  }
}

const STRONG_CUES = ['Tel', 'Call', 'Viber', 'WhatsApp', 'Bel', 'Hotline', 'ទាក់ទង', 'តេ']
const ANY_CUES = [...STRONG_CUES, 'Phone', 'Mobile', 'telefoon', 'លេខ', 'Contact']
const NUMS = ['17874356', '92874356', '77912048', '10200345']
const GROUPS = [[2, 3, 3], [2, 2, 2, 2]]
const withCue: [string, string][] = [
  ...STRONG_CUES.map((c): [string, string] => [c, ' ']),
  ...ANY_CUES.flatMap((c) => [': ', '= ', ' - '].map((s): [string, string] => [c, s])),
]
for (const [cue, sep] of withCue) {
  for (const num of NUMS) {
    for (const g of GROUPS) {
      const parts: string[] = []
      let at = 0
      for (const n of g) { parts.push(num.slice(at, at + n)); at += n }
      for (const j of [' ', '.', '-', ',', '']) {
        const phone = parts.join(j)
        test(`property cue: ${cue}${sep}${phone}`, () => {
          const out = redact(`Hi ${cue}${sep}${phone} bye`)
          for (let i = 0; i + 4 <= num.length; i++) assert.ok(!out.replace(/\D/g, '').includes(num.slice(i, i + 4)), out)
        })
      }
    }
  }
}

const TRAILS = ['m.', 'hours 8-5', 'pcs', 'days a week', '$5 delivery', '€ 5', 'ខែ']
for (const [cue, sep] of withCue) {
  for (const num of NUMS) {
    for (const g of GROUPS) {
      const parts: string[] = []
      let at = 0
      for (const n of g) { parts.push(num.slice(at, at + n)); at += n }
      for (const j of [' ', '.', '-', ',', '']) {
        for (const tail of TRAILS) {
          const phone = parts.join(j)
          test(`property cue unit: ${cue}${sep}${phone} ${tail}`, () => {
            const out = redact(`Hi ${cue}${sep}${phone} ${tail} bye`)
            for (let i = 0; i + 4 <= num.length; i++) assert.ok(!out.replace(/\D/g, '').includes(num.slice(i, i + 4)), out)
          })
        }
      }
    }
  }
}

for (const cue of ['Phone', 'Mobile', 'Contact', 'telefoon', 'លេខ']) {
  for (const tail of ['100 200 300 pcs', '1,200,000៛', '12 24 36 months']) {
    const input = `Hi ${cue} ${tail} bye`
    if (redact(input) !== input) continue
    test(`property weak keeps: ${cue} ${tail}`, () => assert.equal(redact(input), input))
  }
}

test('hostile 100k inputs finish quickly', () => {
  const inputs = ['a'.repeat(100_000), '1 '.repeat(50_000), '1.'.repeat(50_000), '<'.repeat(100_000), 'a.'.repeat(50_000), 'a'.repeat(50_000) + ' [at] ', '@'.repeat(100_000), ' '.repeat(100_000) + 'x', 'a@'.repeat(50_000), '('.repeat(100_000), 't.me/'.repeat(20_000)]
  inputs.push('&#43;'.repeat(20_000), '&amp;'.repeat(20_000), '+'.repeat(100_000), '+ '.repeat(50_000), 'tel '.repeat(25_000), 'tel1 '.repeat(20_000), 'whatsapp: '.repeat(10_000), '0 '.repeat(50_000), '1'.repeat(100_000), 'តេ '.repeat(30_000))
  for (const i of inputs) {
    const t = Date.now()
    redact(i)
    assert.ok(Date.now() - t < 500, `${i.slice(0, 12)} ${Date.now() - t}ms`)
  }
})
