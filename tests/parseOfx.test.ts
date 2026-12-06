import test from 'node:test'
import assert from 'node:assert/strict'
import { parseOfx, looksLikeOfx } from '../lib/bank/parseOfx.ts'

const SGML = `OFXHEADER:100
DATA:OFXSGML
VERSION:102
<OFX>
<BANKMSGSRSV1><STMTTRNRS><STMTRS>
<CURDEF>ZAR
<BANKTRANLIST>
<STMTTRN>
<TRNTYPE>CREDIT
<DTPOSTED>20261003120000.000[+2:SAST]
<TRNAMT>1500.00
<FITID>1
<NAME>EFT INV-0042
<MEMO>Mthembu Trading
</STMTTRN>
<STMTTRN>
<TRNTYPE>DEBIT
<DTPOSTED>20261004
<TRNAMT>-250.50
<FITID>2
<NAME>WOOLWORTHS CAFE
</STMTTRN>
<STMTTRN>
<TRNTYPE>DEBIT
<DTPOSTED>20261005
<TRNAMT>0.00
<NAME>ZERO FEE
</STMTTRN>
</BANKTRANLIST>
</STMTRS></STMTTRNRS></BANKMSGSRSV1>
</OFX>`

const XML = `<?xml version="1.0"?><OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><CURDEF>ZAR</CURDEF><BANKTRANLIST>
<STMTTRN><TRNTYPE>DEBIT</TRNTYPE><DTPOSTED>20261010</DTPOSTED><TRNAMT>-1,234.56</TRNAMT><NAME>Rent &amp; Levies</NAME></STMTTRN>
<STMTTRN><TRNTYPE>CREDIT</TRNTYPE><DTPOSTED>20261011</DTPOSTED><TRNAMT>99,5</TRNAMT><NAME>Refund</NAME><MEMO>Refund</MEMO></STMTTRN>
</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`

test('reads OFX 1.x SGML: signed amounts, dates, name+memo, skips zero lines', () => {
  const r = parseOfx(SGML)
  assert.equal(r.error, null)
  assert.deepEqual(r.rows.map((x) => [x.date, x.amount, x.description]), [
    ['2026-10-03', 1500, 'EFT INV-0042 Mthembu Trading'],
    ['2026-10-04', -250.5, 'WOOLWORTHS CAFE'],
  ])
  assert.equal(r.skipped, 1)
})

test('reads OFX 2.x XML, decodes entities, handles comma thousands and decimals', () => {
  const r = parseOfx(XML)
  assert.equal(r.error, null)
  assert.deepEqual(r.rows.map((x) => [x.amount, x.description]), [[-1234.56, 'Rent & Levies'], [99.5, 'Refund']])
})

test('refuses a statement that is not in rands', () => {
  const r = parseOfx(SGML.replace('<CURDEF>ZAR', '<CURDEF>USD'))
  assert.match(r.error ?? '', /USD/)
  assert.equal(r.rows.length, 0)
})

test('a file with no transactions is an error, not an empty success', () => {
  assert.match(parseOfx('<OFX><CURDEF>ZAR</OFX>').error ?? '', /No transactions/)
})

test('detects OFX by content', () => {
  assert.equal(looksLikeOfx(SGML), true)
  assert.equal(looksLikeOfx(XML), true)
  assert.equal(looksLikeOfx('Date,Description,Amount\n2026-01-01,x,1'), false)
})
