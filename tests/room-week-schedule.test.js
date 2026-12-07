const test = require('node:test');
const assert = require('node:assert/strict');
const { buildRoomWeekSchedule } = require('../room-week-schedule');

const room = { operating_start: '08:00:00', operating_end: '13:00:00' };

test('builds weekday schedule blocks and only offers genuinely free gaps', () => {
  const schedule = buildRoomWeekSchedule({
    room,
    today: '2026-11-23',
    nowTime: '07:00',
    reservations: [
      { reservation_date: '2026-11-23', start_time: '09:00:00', end_time: '10:00:00', status: 'approved', purpose: 'Programming 1' },
      { reservation_date: '2026-11-24', start_time: '10:00:00', end_time: '11:00:00', status: 'pending', purpose: 'Networking Lab' }
    ],
    maintenance: [
      { start_date: '2026-11-25', start_time: '08:00:00', end_date: '2026-11-25', end_time: '09:00:00' }
    ]
  });

  assert.equal(schedule.weekStart, '2026-11-23');
  assert.deepEqual(schedule.days[0].blocks.map(({ type }) => type), ['approved']);
  assert.equal(schedule.days[0].blocks[0].displayTime, '9 AM - 10 AM');
  assert.deepEqual(schedule.days[0].freeSlots.map(({ startTime, endTime }) => [startTime, endTime]), [
    ['08:00', '09:00'],
    ['10:00', '13:00']
  ]);
  assert.equal(schedule.days[1].blocks[0].type, 'pending');
  assert.equal(schedule.days[2].blocks[0].type, 'maintenance');
  assert.equal(schedule.days.length, 5);
});

test('does not offer past slots or time before now today', () => {
  const schedule = buildRoomWeekSchedule({
    room,
    today: '2026-11-24',
    nowTime: '10:30',
    reservations: [],
    maintenance: []
  });

  assert.deepEqual(schedule.days[1].freeSlots.map(({ startTime, endTime }) => [startTime, endTime]), [
    ['10:30', '13:00']
  ]);
  assert.deepEqual(schedule.days[0].freeSlots, []);
});

test('shows the next weekday schedule when today is on the weekend', () => {
  const schedule = buildRoomWeekSchedule({
    room,
    today: '2026-11-22',
    nowTime: '10:30',
    reservations: [],
    maintenance: []
  });

  assert.equal(schedule.weekStart, '2026-11-23');
  assert.deepEqual(schedule.days.map(day => day.date), [
    '2026-11-23',
    '2026-11-24',
    '2026-11-25',
    '2026-11-26',
    '2026-11-27'
  ]);
  assert.equal(schedule.days[0].freeSlots.length, 1);
});
