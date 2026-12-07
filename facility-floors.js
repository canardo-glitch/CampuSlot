function normalizeMaxFloor(value, fallback = Infinity) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function buildFloorSections(rooms, { maxFloor = Infinity } = {}) {
  if (!Array.isArray(rooms)) return [];

  const floorLimit = normalizeMaxFloor(maxFloor, Infinity);
  const floors = new Map();

  for (const room of rooms) {
    const key = String(room.floor || '').trim();
    const normalized = key.toLocaleLowerCase();
    const numericFloor = normalized.includes('ground')
      ? 1
      : Number(normalized.match(/\d+/)?.[0] || 0);
    if (numericFloor && numericFloor > floorLimit) continue;
    const identity = key.toLocaleLowerCase();
    if (!floors.has(identity)) {
      floors.set(identity, { key, label: key || 'Floor not set' });
    }
  }

  return [...floors.values()]
    .sort((left, right) => {
      if (!left.key) return right.key ? 1 : 0;
      if (!right.key) return -1;
      const leftNumber = left.label.match(/\d+/);
      const rightNumber = right.label.match(/\d+/);
      const leftOrder = leftNumber ? Number(leftNumber[0]) : Number.POSITIVE_INFINITY;
      const rightOrder = rightNumber ? Number(rightNumber[0]) : Number.POSITIVE_INFINITY;
      return leftOrder - rightOrder || left.label.localeCompare(right.label, undefined, { sensitivity: 'base', numeric: true });
    })
    .map((floor, index) => ({ ...floor, number: index + 1 }));
}

function filterRoomsByMaxFloor(rooms, maxFloor = Infinity) {
  if (!Array.isArray(rooms)) return [];

  const floorLimit = normalizeMaxFloor(maxFloor, Infinity);
  if (!Number.isFinite(floorLimit)) return rooms;
  return rooms.filter(room => {
    const normalized = String(room.floor || '').trim().toLocaleLowerCase();
    if (normalized.includes('ground')) return floorLimit >= 1;
    const floorNumber = Number(normalized.match(/\d+/)?.[0] || 0);
    return floorNumber > 0 && floorNumber <= floorLimit;
  });
}

module.exports = { buildFloorSections, filterRoomsByMaxFloor };
