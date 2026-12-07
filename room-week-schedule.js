function dateToMinutes(value) {
  const match = String(value || '').match(/^(\d{1,2}):(\d{2})/);
  return match ? Number(match[1]) * 60 + Number(match[2]) : 0;
}

function minutesToTime(minutes) {
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

function displayTime(minutes) {
  const hour = Math.floor(minutes / 60);
  const minute = minutes % 60;
  const twelveHour = hour % 12 || 12;
  return `${twelveHour}${minute ? `:${String(minute).padStart(2, '0')}` : ''} ${hour < 12 ? 'AM' : 'PM'}`;
}

function addDays(date, count) {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + count);
  return value.toISOString().slice(0, 10);
}

function weekStartFor(date) {
  const value = new Date(`${date}T00:00:00Z`);
  const day = value.getUTCDay();
  if (day === 0 || day === 6) return addDays(date, day === 0 ? 1 : 2);
  const mondayOffset = (day + 6) % 7;
  return addDays(date, -mondayOffset);
}

function buildRoomWeekSchedule({ room, reservations, maintenance, today, nowTime }) {
  const operatingStart = dateToMinutes(room.operating_start);
  const operatingEnd = dateToMinutes(room.operating_end);
  const duration = operatingEnd - operatingStart;
  const weekStart = weekStartFor(today);
  const days = Array.from({ length: 5 }, (_, index) => {
    const date = addDays(weekStart, index);
    const blocks = [
      ...reservations
        .filter(item => item.reservation_date === date)
        .map(item => ({
          type: item.status,
          title: item.purpose || 'Reservation',
          start: dateToMinutes(item.start_time),
          end: dateToMinutes(item.end_time)
        })),
      ...maintenance
        .filter(item => item.start_date <= date && item.end_date >= date)
        .map(item => ({
          type: 'maintenance',
          title: 'Maintenance',
          start: item.start_date === date ? dateToMinutes(item.start_time) : operatingStart,
          end: item.end_date === date ? dateToMinutes(item.end_time) : operatingEnd
        }))
    ].map(block => ({
      ...block,
      start: Math.max(operatingStart, block.start),
      end: Math.min(operatingEnd, block.end)
    })).filter(block => block.end > block.start).sort((a, b) => a.start - b.start);

    const freeSlots = [];
    const isBookableDate = date >= today;
    let cursor = Math.max(operatingStart, date === today ? dateToMinutes(nowTime) : operatingStart);
    for (const block of blocks) {
      if (block.start > cursor && isBookableDate) {
        freeSlots.push({ start: cursor, end: block.start });
      }
      cursor = Math.max(cursor, block.end);
    }
    if (cursor < operatingEnd && isBookableDate) {
      freeSlots.push({ start: cursor, end: operatingEnd });
    }

    return {
      date,
      label: new Intl.DateTimeFormat('en', { weekday: 'short', timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`)),
      dayNumber: Number(date.slice(-2)),
      isToday: date === today,
      blocks: blocks.map(block => ({
        ...block,
        top: ((block.start - operatingStart) / duration) * 100,
        height: ((block.end - block.start) / duration) * 100,
        startTime: minutesToTime(block.start),
        endTime: minutesToTime(block.end),
        displayTime: `${displayTime(block.start)} - ${displayTime(block.end)}`
      })),
      freeSlots: freeSlots.map(slot => ({
        startTime: minutesToTime(slot.start),
        endTime: minutesToTime(slot.end),
        displayTime: `${displayTime(slot.start)} - ${displayTime(slot.end)}`,
        top: ((slot.start - operatingStart) / duration) * 100,
        height: ((slot.end - slot.start) / duration) * 100
      }))
    };
  });

  return {
    weekStart,
    weekEnd: days[days.length - 1].date,
    operatingStart: minutesToTime(operatingStart),
    operatingEnd: minutesToTime(operatingEnd),
    hourLabels: Array.from(
      { length: Math.floor((operatingEnd - operatingStart) / 60) + 1 },
      (_, index) => displayTime(operatingStart + index * 60)
    ),
    days
  };
}

module.exports = { addDays, buildRoomWeekSchedule, weekStartFor };
