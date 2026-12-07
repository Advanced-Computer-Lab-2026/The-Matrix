const test = require('node:test');
const assert = require('node:assert/strict');
const { summerYearAllowed } = require('../services/summerYearEligibility');
test('new petitions allow this year and future years, excluding previous and invalid years', () => {
  const now = new Date('2026-12-07T12:00:00Z');
  for (const year of ['2026/2027', '2027/2028', '2030']) assert.equal(summerYearAllowed(year, now), true);
  for (const year of ['2025/2026', '2024', '', 'invalid', null]) assert.equal(summerYearAllowed(year, now), false);
});
test('new-year cutoff follows Cairo time', () => {
  const now = new Date('2026-12-31T22:30:00Z');
  assert.equal(summerYearAllowed('2026/2027', now), false);
  assert.equal(summerYearAllowed('2027/2028', now), true);
});
