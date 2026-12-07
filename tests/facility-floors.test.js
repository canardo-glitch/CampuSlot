const test = require('node:test');
const assert = require('node:assert/strict');
const { buildFloorSections, filterRoomsByMaxFloor } = require('../facility-floors');

test('builds distinct, naturally sorted floor sections from a building room list', () => {
  const sections = buildFloorSections([
    { floor: '4th Floor' },
    { floor: '1st Floor' },
    { floor: '2nd Floor' },
    { floor: '2nd Floor' }
  ]);

  assert.deepEqual(sections.map(({ key, label }) => ({ key, label })), [
    { key: '1st Floor', label: '1st Floor' },
    { key: '2nd Floor', label: '2nd Floor' },
    { key: '4th Floor', label: '4th Floor' }
  ]);
  assert.deepEqual(sections.map(({ number }) => number), [1, 2, 3]);
});

test('preserves nonstandard floor labels and groups missing floor values', () => {
  const sections = buildFloorSections([
    { floor: '' },
    { floor: 'Mezzanine' },
    { floor: 'Ground Floor' },
    { floor: null }
  ]);

  assert.deepEqual(sections.map(({ key, label }) => ({ key, label })), [
    { key: 'Ground Floor', label: 'Ground Floor' },
    { key: 'Mezzanine', label: 'Mezzanine' },
    { key: '', label: 'Floor not set' }
  ]);
});

test('handles an empty facility list', () => {
  assert.deepEqual(buildFloorSections([]), []);
});

test('can limit a building to its actual number of floors', () => {
  const sections = buildFloorSections([
    { floor: '1st Floor' },
    { floor: '2nd Floor' },
    { floor: '3rd Floor' },
    { floor: '4th Floor' }
  ], { maxFloor: 2 });

  assert.deepEqual(sections.map(({ label }) => label), ['1st Floor', '2nd Floor']);
});

test('filters unsupported and unset floors from a limited-floor building', () => {
  const rooms = [
    { id: 1, floor: '1st Floor' },
    { id: 2, floor: '2nd Floor' },
    { id: 3, floor: 'Ground Floor' },
    { id: 4, floor: '3rd Floor' },
    { id: 5, floor: '4th Floor' },
    { id: 6, floor: null }
  ];

  assert.deepEqual(filterRoomsByMaxFloor(rooms, 2).map(({ id }) => id), [1, 2, 3]);
  assert.equal(filterRoomsByMaxFloor(rooms).length, rooms.length);
});

test('accepts numeric string floor limits without dropping all rooms', () => {
  const rooms = [
    { id: 1, floor: '1st Floor' },
    { id: 2, floor: '2nd Floor' },
    { id: 3, floor: '3rd Floor' }
  ];

  assert.deepEqual(filterRoomsByMaxFloor(rooms, '2').map(({ id }) => id), [1, 2]);
  assert.deepEqual(buildFloorSections(rooms, { maxFloor: '2' }).map(({ label }) => label), ['1st Floor', '2nd Floor']);
});
