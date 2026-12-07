function maintenanceTimingLabel(startDate, today) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(startDate || '')) || !/^\d{4}-\d{2}-\d{2}$/.test(String(today || ''))) {
    return '';
  }

  const parseDate = value => {
    const [year, month, day] = value.split('-').map(Number);
    const timestamp = Date.UTC(year, month - 1, day);
    const parsed = new Date(timestamp);
    if (parsed.getUTCFullYear() !== year || parsed.getUTCMonth() !== month - 1 || parsed.getUTCDate() !== day) {
      return null;
    }
    return timestamp;
  };

  const start = parseDate(startDate);
  const current = parseDate(today);
  if (start === null || current === null) return '';

  const daysUntilStart = (start - current) / 86400000;
  if (daysUntilStart === 0) return 'later today';
  if (daysUntilStart === 1) return 'tomorrow';
  if (daysUntilStart > 1) {
    return `on ${new Intl.DateTimeFormat('en-PH', {
      month: 'long',
      day: 'numeric',
      year: 'numeric',
      timeZone: 'UTC'
    }).format(start)}`;
  }
  return '';
}

module.exports = { maintenanceTimingLabel };
