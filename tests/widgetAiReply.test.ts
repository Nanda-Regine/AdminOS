import { test } from 'node:test'
import assert from 'node:assert/strict'
import { shouldAiReply, wantsPerson, handoverMessage, buildWidgetSystemPrompt, cleanAiReply, MAX_AI_REPLIES } from '../lib/widget/aiReply.ts'
import { detectLanguage } from '../lib/ai/language.ts'

const base = { enabled: true, lapsed: false, personReplied: false, aiReplies: 0 }

test('the AI answers first, and stops for a person, a lapsed plan, the owner switch or the cap', () => {
  assert.equal(shouldAiReply(base), true)
  assert.equal(shouldAiReply({ ...base, personReplied: true }), false)
  assert.equal(shouldAiReply({ ...base, lapsed: true }), false)
  assert.equal(shouldAiReply({ ...base, enabled: false }), false)
  assert.equal(shouldAiReply({ ...base, aiReplies: MAX_AI_REPLIES }), false)
})

test('asking for a person hands over, in four languages', () => {
  assert.equal(wantsPerson('Can I speak to someone please'), true)
  assert.equal(wantsPerson('Kan ek met iemand praat'), true)
  assert.equal(wantsPerson('Ndifuna ukuthetha nomntu'), true)
  assert.equal(wantsPerson('What time do you open?'), false)
  assert.match(handoverMessage('Xhosa'), /Enkosi/)
  assert.match(handoverMessage('Sesotho'), /Thanks/)
})

test('language detection for the reply', () => {
  assert.equal(detectLanguage('Molo, nivula nini?'), 'Xhosa')
  assert.equal(detectLanguage('Sawubona'), 'Zulu')
  assert.equal(detectLanguage('Goeiedag, asseblief'), 'Afrikaans')
  assert.equal(detectLanguage('Hi there'), 'English')
})

test('the prompt holds the guardrails and only the given facts', () => {
  const p = buildWidgetSystemPrompt({ name: 'Nomsa Hair', services: 'Braids from R450', hours: 'Mon-Sat 8-5' }, 'Xhosa')
  assert.match(p, /Reply in Xhosa/)
  assert.match(p, /Braids from R450/)
  assert.match(p, /Never invent prices/)
  assert.match(p, /not a person/)
  assert.match(buildWidgetSystemPrompt({ name: 'X' }, 'English'), /none provided yet/)
})

test('replies are plain, short and have no em dashes', () => {
  assert.equal(cleanAiReply('**Yes** — we open at 8.'), 'Yes, we open at 8.')
  assert.equal(cleanAiReply('x'.repeat(900)).length, 700)
})
