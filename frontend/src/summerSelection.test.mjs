import test from 'node:test';
import assert from 'node:assert/strict';
import { updateSummerSelection as update } from './summerSelection.js';
const data = () => ({ creditHours: { used: 0, remaining: 6, limit: 6 }, courses: [{ _id: 'a', course: { creditHours: 4 }, request: null }, { _id: 'b', course: { creditHours: 2 }, request: null }] });
test('selection fills hours and removal releases them immediately', () => { const selected = update(data(), 'a', { status: 'Requested' }); assert.equal(selected.creditHours.used, 4); assert.equal(update(selected, 'a', { status: 'Withdrawn' }).creditHours.used, 0); });
test('failed concurrent selection rolls back only its own course', () => { let value = update(data(), 'a', { status: 'Requested' }); value = update(value, 'b', { status: 'Requested' }); value = update(value, 'a', null); assert.equal(value.creditHours.used, 2); assert.equal(value.courses[1].request.status, 'Requested'); });
test('reapplying a result does not count hours twice', () => { const value = update(data(), 'a', { status: 'Requested' }); assert.equal(update(value, 'a', { status: 'Requested' }).creditHours.used, 4); });
