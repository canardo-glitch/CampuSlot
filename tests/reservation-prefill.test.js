const test = require('node:test');
const assert = require('node:assert/strict');
const { availabilityReservationPrefill, isValidAvailabilityTime } = require('../reservation-prefill');

test('validates availability times in 24-hour HH:MM format', () => {
  assert.equal(isValidAvailabilityTime('00:00'), true);
  assert.equal(isValidAvailabilityTime('23:59'), true);
  assert.equal(isValidAvailabilityTime('24:00'), false);
  assert.equal(isValidAvailabilityTime('9:00'), false);
});

test('prefills reservation fields only from a valid availability search', () => {
  assert.deepEqual(availabilityReservationPrefill({
    from: 'availability',
    date: '2026-10-24',
    start_time: '09:30',
    end_time: '11:00',
    people_count: '12'
  }, '2026-10-23'), {
    date: '2026-10-24',
    start_time: '09:30',
    end_time: '11:00',
    people_count: 12
  });
});

test('keeps direct, invalid, and past reservation links blank', () => {
  const validFields = {
    date: '2026-10-24',
    start_time: '09:30',
    end_time: '11:00'
  };
  assert.deepEqual(availabilityReservationPrefill(validFields, '2026-10-23'), {});
  assert.deepEqual(availabilityReservationPrefill({
    from: 'availability',
    ...validFields,
    end_time: '08:30'
  }, '2026-10-23'), {});
  assert.deepEqual(availabilityReservationPrefill({
    from: 'availability',
    ...validFields,
    date: '2026-02-30'
  }, '2026-02-23'), {});
  assert.deepEqual(availabilityReservationPrefill({
    from: 'availability',
    ...validFields,
    date: '2026-10-22'
  }, '2026-10-23'), {});
});
