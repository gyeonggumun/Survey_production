import test from 'node:test';
import assert from 'node:assert/strict';
import { resolvePlan } from './analysisPlan.js';

const questions = [{ id: 'visit', type: 'multiple' }, { id: 'opinion', type: 'text' }];
const plan = { basisId: 'visit', targetId: 'opinion' };

test('a plan follows question IDs after reordering and allows comparing text opinions', () => {
  assert.deepEqual(resolvePlan(questions.toReversed(), plan), plan);
});

test('deleted questions, identical axes and text grouping cannot produce a comparison', () => {
  assert.equal(resolvePlan(questions.slice(0, 1), plan), null);
  assert.equal(resolvePlan(questions, { ...plan, targetId: 'visit' }), null);
  assert.equal(resolvePlan(questions, { basisId: 'opinion', targetId: 'visit' }), null);
});
