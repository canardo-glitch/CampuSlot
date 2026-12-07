const test = require('node:test');
const assert = require('node:assert/strict');
const { nextIsoDate } = require('../reservation-notice');

test('calculates the next calendar date including month and year boundaries', () => {
  assert.equal(nextIsoDate('2026-10-27'), '2026-10-28');
  assert.equal(nextIsoDate('2026-12-31'), '2027-01-01');
  assert.equal(nextIsoDate('2024-02-28'), '2024-02-29');
});

test('rejects invalid ISO dates', () => {
  assert.equal(nextIsoDate('2026-02-29'), '');
  assert.equal(nextIsoDate('2026-13-01'), '');
  assert.equal(nextIsoDate('tomorrow'), '');
});
