import assert from 'node:assert/strict';
import test from 'node:test';
import {
  clampElasticOffset,
  computeRevealRadius,
  computeSwipeRatio,
  evaluatePasscodeFeedback,
  evaluatePasswordStrength,
  evaluatePhoneFeedback,
// @ts-expect-error Node strip-types imports TS directly in unit tests.
} from './motion.ts';

test('computeRevealRadius covers the farthest corner from toggle center', () => {
  const r = computeRevealRadius(100, 50, 1280, 720);
  // Farthest corner is (1280, 720): dx=1180, dy=670 -> ceil(hypot(1180, 670)) = 1357
  assert.equal(r, Math.ceil(Math.hypot(1180, 670)));
});

test('evaluatePasswordStrength tracks checks in real time as user types', () => {
  const empty = evaluatePasswordStrength('');
  assert.equal(empty.level, 'empty');
  assert.equal(empty.score, 0);

  const short = evaluatePasswordStrength('Ab1!', 8);
  assert.equal(short.level, 'weak');
  assert.equal(short.checks.minLengthMet, false);
  assert.equal(short.checks.hasNumber, true);
  assert.equal(short.checks.hasSymbolOrUpper, true);

  const good = evaluatePasswordStrength('password9', 8);
  assert.equal(good.level, 'good');
  assert.equal(good.score, 3);
  assert.equal(good.checks.minLengthMet, true);
  assert.equal(good.checks.hasNumber, true);
  assert.equal(good.checks.hasSymbolOrUpper, false);

  const strong = evaluatePasswordStrength('ZahyaPass9!', 8);
  assert.equal(strong.level, 'strong');
  assert.equal(strong.score, 4);
});

test('evaluatePasscodeFeedback validates 4-12 chars and warns on repeated single char', () => {
  assert.equal(evaluatePasscodeFeedback('12').valid, false);
  assert.equal(evaluatePasscodeFeedback('1111').valid, false);
  assert.equal(evaluatePasscodeFeedback('1111').notTrivial, false);
  assert.equal(evaluatePasscodeFeedback('4829').valid, true);
});

test('evaluatePhoneFeedback flags invalid letters, partial numbers, and valid phones', () => {
  assert.equal(evaluatePhoneFeedback('').state, 'empty');
  assert.equal(evaluatePhoneFeedback('0123').state, 'typing');
  assert.equal(evaluatePhoneFeedback('+201286667988').state, 'valid');
  assert.equal(evaluatePhoneFeedback('012abc').state, 'invalid');
});

test('clampElasticOffset damps overscroll strictly under maxPull and preserves sign', () => {
  const pos = clampElasticOffset(500, 24);
  const neg = clampElasticOffset(-500, 24);
  assert.ok(pos > 20 && pos <= 24);
  assert.ok(neg < -20 && neg >= -24);
  assert.equal(clampElasticOffset(0, 24), 0);
});

test('computeSwipeRatio normalizes drag distance cleanly between 0 and 1', () => {
  assert.equal(computeSwipeRatio(0, 140), 0);
  assert.equal(computeSwipeRatio(-70, 140), 0.5);
  assert.equal(computeSwipeRatio(-400, 140), 1);
});
