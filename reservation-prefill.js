function isValidAvailabilityTime(value) {
  return typeof value === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
}

function isValidIsoDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return parsed.getUTCFullYear() === year
    && parsed.getUTCMonth() === month - 1
    && parsed.getUTCDate() === day;
}

function availabilityReservationPrefill(query, today) {
  if (query.from !== 'availability'
    || !isValidIsoDate(query.date)
    || query.date < today
    || !isValidAvailabilityTime(query.start_time)
    || !isValidAvailabilityTime(query.end_time)
    || query.start_time >= query.end_time) {
    return {};
  }

  const prefill = {
    date: query.date,
    start_time: query.start_time,
    end_time: query.end_time
  };
  const rawPeopleCount = query.people_count || query.capacity;
  const peopleCount = typeof rawPeopleCount === 'string' && /^\d+$/.test(rawPeopleCount)
    ? Number(rawPeopleCount)
    : NaN;
  if (Number.isInteger(peopleCount) && peopleCount > 0) {
    prefill.people_count = peopleCount;
  }
  return prefill;
}

module.exports = { availabilityReservationPrefill, isValidAvailabilityTime, isValidIsoDate };
