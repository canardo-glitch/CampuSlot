const test = require('node:test');
const assert = require('node:assert/strict');
const { maintenanceTimingLabel } = require('../maintenance-notice');

test('labels maintenance scheduled today and tomorrow', () => {
  assert.equal(maintenanceTimingLabel('2026-10-23', '2026-10-23'), 'later today');
  assert.equal(maintenanceTimingLabel('2026-10-24', '2026-10-23'), 'tomorrow');
});

test('uses a clear date for maintenance scheduled further ahead', () => {
  assert.equal(maintenanceTimingLabel('2026-10-25', '2026-10-23'), 'on October 25, 2026');
});

test('does not create invalid dates or label past schedules as upcoming', () => {
  assert.equal(maintenanceTimingLabel('2026-02-30', '2026-02-23'), '');
  assert.equal(maintenanceTimingLabel('not-a-date', '2026-10-23'), '');
  assert.equal(maintenanceTimingLabel('2026-10-22', '2026-10-23'), '');
});
