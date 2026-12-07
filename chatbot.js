/* ==========================================================================
   CampuSlot assistant (rule-based, no external API needed)
   - Answers common questions from live database facts
   - Guides a user through finding and reserving a room / laboratory
   - Reuses the same reservation rules as POST /reserve.php

   Mounted from server.js:   require('./chatbot')(app, { ...helpers })
   Endpoint:                  POST /api/chatbot  { message?, action?, value? }
   ========================================================================== */

const MONTHS = ['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
const MONTH_ALT = '(january|jan|february|feb|march|mar|april|apr|may|june|jun|july|jul|august|aug|september|sept|sep|october|oct|november|nov|december|dec)';
const WEEKDAYS = ['sunday','monday','tuesday','wednesday','thursday','friday','saturday'];

/* ---------- small date / time helpers (all local time) ---------- */
const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (d, n) => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() + n); return x; };
const isYmd = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && !Number.isNaN(Date.parse(s + 'T12:00:00'));
const isHm = s => /^([01]?\d|2[0-3]):[0-5]\d$/.test(String(s || ''));
const normHm = s => { const [h, m] = String(s).split(':'); return `${pad(+h)}:${pad(+m)}`; };
const toMin = s => { const m = String(s || '').match(/^(\d{1,2}):(\d{2})/); return m ? (+m[1]) * 60 + (+m[2]) : NaN; };
const fromMin = n => `${pad(Math.floor(n / 60))}:${pad(n % 60)}`;
function prettyDate(s) {
  const d = new Date(s + 'T12:00:00');
  return d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
}
function prettyTime(s) {
  const m = toMin(s); if (Number.isNaN(m)) return s;
  let h = Math.floor(m / 60); const mm = m % 60; const ap = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12; return `${h}:${pad(mm)} ${ap}`;
}

/* ---------- slot extraction from free text ---------- */
function extractDate(text, now) {
  const t = text.toLowerCase();
  let m;
  if ((m = t.match(/\b(\d{4})-(\d{2})-(\d{2})\b/)) && isYmd(m[0])) return m[0];
  if (/\bday after tomorrow\b/.test(t)) return ymd(addDays(now, 2));
  if (/\b(tomorrow|tmrw|tom)\b/.test(t)) return ymd(addDays(now, 1));
  if (/\b(today|tonight|this (morning|afternoon|evening))\b/.test(t)) return ymd(now);
  // "oct 15", "october 15th", "15 oct", optional year
  let re = new RegExp(`\\b${MONTH_ALT}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?\\b`);
  let re2 = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH_ALT}\\.?(?:,?\\s+(\\d{4}))?\\b`);
  let mon, day, year;
  if ((m = t.match(re))) { mon = m[1]; day = +m[2]; year = m[3]; }
  else if ((m = t.match(re2))) { day = +m[1]; mon = m[2]; year = m[3]; }
  if (mon && day >= 1 && day <= 31) {
    const mi = MONTHS.indexOf(mon.slice(0, 3));
    let y = year ? +year : now.getFullYear();
    let d = new Date(y, mi, day);
    if (!year && ymd(d) < ymd(now)) d = new Date(y + 1, mi, day);
    if (d.getMonth() === mi) return ymd(d);
  }
  // numeric 10/15 or 10/15/2026 (month/day)
  if ((m = t.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/))) {
    const mi = +m[1] - 1, day2 = +m[2];
    if (mi >= 0 && mi < 12 && day2 >= 1 && day2 <= 31) {
      let y = m[3] ? (+m[3] < 100 ? 2000 + +m[3] : +m[3]) : now.getFullYear();
      let d = new Date(y, mi, day2);
      if (!m[3] && ymd(d) < ymd(now)) d = new Date(y + 1, mi, day2);
      if (d.getMonth() === mi) return ymd(d);
    }
  }
  // weekday names
  for (let i = 0; i < 7; i++) {
    const w = WEEKDAYS[i];
    if (new RegExp(`\\b(next\\s+)?(${w}|${w.slice(0, 3)}\\.?)\\b`).test(t) && (t.includes(w) || new RegExp(`\\b${w.slice(0, 3)}\\b`).test(t))) {
      let diff = (i - now.getDay() + 7) % 7;
      if (diff === 0) diff = 7;
      return ymd(addDays(now, diff));
    }
  }
  return null;
}

function resolveClock(h, mi, mer, assumePm) {
  h = +h; mi = +(mi || 0);
  if (h > 24 || mi > 59) return null;
  if (mer) {
    mer = mer.toLowerCase().replace(/\./g, '');
    if (mer === 'pm' && h < 12) h += 12;
    if (mer === 'am' && h === 12) h = 0;
  } else if (assumePm && h >= 1 && h <= 6) h += 12; // 1-6 without am/pm in a 7am-9pm facility means afternoon
  if (h > 23) return null;
  return h * 60 + mi;
}

function extractTimes(text) {
  const t = text.toLowerCase().replace(/\u2013|\u2014/g, '-');
  let out = {};
  // remove dates so "10/15" or "oct 15" does not read as a time
  const cleaned = t
    .replace(/\b\d{4}-\d{2}-\d{2}\b/g, ' ')
    .replace(/\b\d{1,2}\/\d{1,2}(\/\d{2,4})?\b/g, ' ')
    .replace(new RegExp(`\\b${MONTH_ALT}\\.?\\s+\\d{1,2}(st|nd|rd|th)?\\b`, 'g'), ' ')
    .replace(new RegExp(`\\b\\d{1,2}(st|nd|rd|th)?\\s+(of\\s+)?${MONTH_ALT}\\b`, 'g'), ' ');
  const T = '(\\d{1,2})(?::(\\d{2}))?\\s*(a\\.?m\\.?|p\\.?m\\.?)?';
  let m = cleaned.match(new RegExp(`\\b${T}\\s*(?:to|-|until|till|up to|through)\\s*${T}(?!\\d)`));
  if (m) {
    const [, h1, m1, a1, h2, m2, a2] = m;
    // ignore things like "30 to 40 people"
    const after = cleaned.slice(m.index + m[0].length, m.index + m[0].length + 14);
    const hasMer = a1 || a2 || m1 || m2;
    if (hasMer || !/^\s*(people|persons|students|pax)/.test(after)) {
      let s, e;
      if (a2 && !a1) {
        e = resolveClock(h2, m2, a2, true);
        s = resolveClock(h1, m1, a2, false);
        if (s >= e) s = resolveClock(h1, m1, a2 === 'pm' ? 'am' : 'pm', false);
      } else if (a1 && !a2) {
        s = resolveClock(h1, m1, a1, true);
        e = resolveClock(h2, m2, a1, false);
        if (e <= s) e = resolveClock(h2, m2, a1 === 'am' ? 'pm' : 'am', false);
      } else {
        s = resolveClock(h1, m1, a1, true);
        e = resolveClock(h2, m2, a2, true);
        if (s != null && e != null && e <= s && e < 12 * 60) e += 12 * 60;
      }
      if (s != null && e != null && s < e && e <= 24 * 60) { out.start = fromMin(s); out.end = fromMin(e); return out; }
    }
  }
  // "at 2pm" / "2pm" / "14:00"  -> start only
  m = cleaned.match(/\b(?:at|from|starting|start|around|by)?\s*(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)\b/) ||
      cleaned.match(/\b(?:at|from|starting)\s+(\d{1,2})(?::(\d{2}))?\s*()(?![\d])/) ||
      cleaned.match(/\b([01]?\d|2[0-3]):([0-5]\d)()\b/);
  if (m) {
    const s = resolveClock(m[1], m[2], m[3] || '', true);
    if (s != null) out.start = fromMin(s);
  }
  // duration "for 2 hours", "1.5 hrs", "90 minutes"
  m = cleaned.match(/\b(\d+(?:\.\d+)?)\s*(hours?|hrs?|h)\b/);
  if (m) out.durationMin = Math.round(parseFloat(m[1]) * 60);
  else if ((m = cleaned.match(/\b(\d{2,3})\s*(minutes?|mins?)\b/))) out.durationMin = +m[1];
  if (out.start && out.durationMin && !out.end) out.end = fromMin(Math.min(toMin(out.start) + out.durationMin, 24 * 60 - 1));
  if (/\bwhole day|all day|full day\b/.test(cleaned)) { out.start = '08:00'; out.end = '17:00'; }
  return out;
}

function extractPeople(text, bareNumberOk) {
  const t = text.toLowerCase();
  let m = t.match(/\b(\d{1,3})\s*(?:\+\s*)?(people|persons?|students?|pax|attendees?|participants?|seats?|learners?|heads?|guests?|of us)\b/) ||
          t.match(/\b(?:capacity|for|good for|fit|accommodate|about|around|approx(?:imately)?)\s*(?:of\s*)?(\d{1,3})\b(?!\s*(?:am|pm|:|hours?|hrs?|h\b|minutes?|mins?|st|nd|rd|th|\/|-))/);
  if (m && +m[1] >= 1 && +m[1] <= 500) return +m[1];
  if (bareNumberOk && (m = t.trim().match(/^(\d{1,3})$/)) && +m[1] >= 1 && +m[1] <= 500) return +m[1];
  return null;
}

function extractType(text) {
  const t = text.toLowerCase();
  if (/\b(labs?|laborator(y|ies))\b/.test(t)) return 'laboratory';
  if (/\b(classrooms?|class room|lecture (room|hall)|lecture)\b/.test(t)) return 'room';
  if (/\b(any|either|doesn'?t matter|no preference|whatever)\b/.test(t)) return 'all';
  return null;
}

function extractSlots(text, now, ctx = {}) {
  const s = {};
  const d = extractDate(text, now); if (d) s.date = d;
  const tm = extractTimes(text);
  if (tm.start) s.start = tm.start;
  if (tm.end) s.end = tm.end;
  if (tm.durationMin) s.durationMin = tm.durationMin;
  const p = extractPeople(text, ctx.step === 'people'); if (p) s.people = p;
  const ty = extractType(text); if (ty) s.type = ty;
  return s;
}

/* ---------- intents (questions) ---------- */
const INTENTS = [
  { id: 'greet', re: /^(hi|hello|hey|good (morning|afternoon|evening)|yo|hola|kumusta)\b/ },
  { id: 'thanks', re: /\b(thanks|thank you|salamat|ty|tysm)\b/ },
  { id: 'bye', re: /^(bye|goodbye|see you|that'?s all|no thanks)\b/ },
  { id: 'help', re: /\b(help|what can you do|menu)\b/ },
  { id: 'cancel_res', re: /\b(cancel (my |a |the )?(reservation|booking)|cancel reservation|cancel booking)\b/ },
  { id: 'my_res', re: /\b(my (reservations?|bookings?)|upcoming (reservations?|bookings?)|reservation status|booking status|check (my )?(reservation|booking))\b/ },
  { id: 'how', re: /\b(how (do|can|to|does)|steps|process|procedure|guide|tutorial)\b.*\b(reserve|book|reservation|booking|use|work|start)\b|\bhow (it|campuslot|spacezy) works\b/ },
  { id: 'price', re: /\b(price|prices|rate|rates|fee|fees|cost|costs|how much|charge|charges|rent|rental|pay how much|hourly)\b/ },
  { id: 'payment', re: /\b(pay|payment|payments|invoice|invoices|gcash|maya|maribank|credit card|debit card|receipt|bill|billing)\b/ },
  { id: 'book', re: /\b(reserve|book|booking|reservation|schedule|find (me )?(a |an )?(room|lab|laborator|classroom)|available|availability|vacant|free (room|lab|slot)|need (a |an )?(room|lab|classroom)|looking for (a |an )?(room|lab|classroom))\b/ },
  { id: 'hours', re: /\b(hours|open(ing)?|close|closing|operating|what time|until when|schedule of rooms)\b/ },
  { id: 'buildings', re: /\b(buildings?|where|location|campus|floors?|which building)\b/ },
  { id: 'spaces', re: /\b(labs?|laborator(y|ies)|classrooms?|rooms?|capacity|how many (rooms|labs|seats)|seats?|types? of)\b/ },
  { id: 'approval', re: /\b(approv(e|al|ed)|pending|how long|confirm(ed|ation)?|reject(ed)?|status)\b/ },
  { id: 'account', re: /\b(log ?in|sign ?in|register|sign ?up|account|password|profile|forgot)\b/ },
  { id: 'notif', re: /\b(notification|notifications|alerts?|updates?)\b/ },
  { id: 'feedback', re: /\b(feedback|complain|complaint|report (an )?issue|issue|problem|broken|suggest(ion)?)\b/ },
  { id: 'contact', re: /\b(contact|support|admin|office|email|phone|call)\b/ },
  { id: 'about', re: /\b(what is (campuslot|spacezy)|about|who (are|made)|campuslot|spacezy)\b/ }
];
function detectIntent(text) {
  const t = text.toLowerCase().trim();
  const words = t.split(/\s+/).length;
  for (const it of INTENTS) {
    if (it.id === 'greet' && words > 3) continue; // "hi, I want to reserve..." should not stop at the greeting
    if (it.re.test(t)) return it.id;
  }
  return null;
}

/* ---------- reply builders ---------- */
const T = text => ({ type: 'text', text });
const chip = (label, extra = {}) => ({ label, ...extra });
const MAIN_CHIPS = () => [
  chip('Reserve a room', { message: 'I want to reserve a room', kind: 'primary' }),
  chip('Check availability', { message: 'What rooms are available?' }),
  chip('My reservations', { message: 'Show my reservations' }),
  chip('Is reservation free?', { message: 'How much does it cost?' }),
  chip('How it works', { message: 'How do I reserve a room?' })
];

module.exports = function registerChatbot(app, deps) {
  const { getPool, makeNo, audit, notifyUser, currentUser } = deps;
  const RATE = new Map(); // simple per-session throttle

  /* --- data helpers --- */
  async function loadBuildings(pool) {
    const [rows] = await pool.query("SELECT b.id,b.name,b.code,COUNT(DISTINCT r.id) room_count FROM buildings b LEFT JOIN rooms r ON r.building_id=b.id AND r.status='available' WHERE b.status='active' GROUP BY b.id ORDER BY b.name");
    return rows;
  }
  function findBuilding(text, buildings) {
    const t = ' ' + text.toLowerCase().replace(/[^a-z0-9 ]/g, ' ') + ' ';
    let best = null, bestScore = 0;
    for (const b of buildings) {
      let score = 0;
      const code = String(b.code || '').toLowerCase();
      if (code && t.includes(' ' + code + ' ')) score += 3;
      const words = String(b.name || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(w => w.length > 3 && !['building', 'college', 'hall', 'room', 'center', 'centre', 'the'].includes(w));
      for (const w of words) if (t.includes(' ' + w + ' ')) score += 2;
      if (score > bestScore) { best = b; bestScore = score; }
    }
    return bestScore >= 2 ? best : null;
  }
  async function searchRooms(pool, s) {
    // identical rules to GET /search.php
    let sql = "SELECT r.*,b.name building_name FROM rooms r JOIN buildings b ON b.id=r.building_id WHERE r.status='available' AND b.status='active' AND r.capacity>=? AND r.operating_start<=? AND r.operating_end>=? AND NOT (b.code='CCS' AND LOWER(COALESCE(r.room_type,'')) LIKE '%laboratory%' AND NULLIF(TRIM(r.image),'') IS NULL)";
    const params = [s.people || 1, s.start, s.end];
    if (s.building_id) { sql += ' AND r.building_id=?'; params.push(s.building_id); }
    if (s.type === 'laboratory') sql += " AND LOWER(COALESCE(r.room_type,'')) LIKE '%laboratory%'";
    else if (s.type === 'room') sql += " AND LOWER(COALESCE(r.room_type,'')) NOT LIKE '%laboratory%'";
    sql += " AND NOT EXISTS (SELECT 1 FROM reservations x WHERE x.room_id=r.id AND x.reservation_date=? AND x.status IN ('pending','approved') AND x.start_time<? AND x.end_time>?)";
    params.push(s.date, s.end, s.start);
    const [rows] = await pool.execute(sql + ' ORDER BY r.capacity ASC,b.name,r.name LIMIT 6', params);
    return rows;
  }
  const roomCard = r => {
    return {
      id: r.id,
      name: r.name + (r.room_number ? ` (${r.room_number})` : ''),
      sub: `${r.building_name}${r.floor ? ' \u2022 ' + r.floor : ''} \u2022 up to ${r.capacity} people`,
      image: r.image || ''
    };
  };

  /* --- validation (mirrors POST /reserve.php) --- */
  async function validateBooking(pool, room, s, now) {
    if (!room) return 'That room could not be found.';
    if (room.status !== 'available') return 'That room is not available for reservation right now.';
    if (!isYmd(s.date)) return 'I need a valid date.';
    if (s.date < ymd(now)) return 'That date has already passed.';
    if (!isHm(s.start) || !isHm(s.end) || toMin(s.start) >= toMin(s.end)) return 'The end time must be later than the start time.';
    if (s.date === ymd(now) && toMin(s.start) <= now.getHours() * 60 + now.getMinutes()) return 'That start time has already passed today.';
    const people = Number(s.people);
    if (!Number.isInteger(people) || people < 1 || people > Number(room.capacity)) return `This room fits 1 to ${room.capacity} people.`;
    if (toMin(s.start) < toMin(room.operating_start) || toMin(s.end) > toMin(room.operating_end)) return `This room operates from ${prettyTime(String(room.operating_start).slice(0, 5))} to ${prettyTime(String(room.operating_end).slice(0, 5))}.`;
    const [c] = await pool.execute("SELECT COUNT(*) n FROM reservations WHERE room_id=? AND reservation_date=? AND status IN ('pending','approved') AND start_time<? AND end_time>?", [room.id, s.date, s.end, s.start]);
    if (c[0].n > 0) return 'Someone just reserved that room for the same time.';
    return '';
  }

  function summaryOf(room, s) {
    return {
      type: 'summary',
      title: 'Please confirm your reservation',
      rows: [
        ['Room', `${room.name}${room.room_number ? ' (' + room.room_number + ')' : ''}`],
        ['Building', room.building_name],
        ['Date', prettyDate(s.date)],
        ['Time', `${prettyTime(s.start)} \u2013 ${prettyTime(s.end)}`],
        ['People', String(s.people)],
        ['Purpose', s.purpose]
      ]
    };
  }

  /* --- booking flow --- */
  const FIELD_ORDER = ['date', 'time', 'people', 'type'];
  function missing(s) {
    if (!s.date) return 'date';
    if (!s.start || !s.end) return s.start ? 'end' : 'time';
    if (!s.people) return 'people';
    if (!s.type) return 'type';
    return null;
  }

  function askFor(field, s, now) {
    const chips = [];
    let text = '';
    if (field === 'date') {
      text = 'Which date do you need the space? You can say things like **tomorrow**, **Friday**, or **Oct 20**.';
      chips.push(chip('Today', { message: 'today' }), chip('Tomorrow', { message: 'tomorrow' }), chip(prettyDate(ymd(addDays(now, 2))).split(',')[0], { message: ymd(addDays(now, 2)) }));
    } else if (field === 'time' || field === 'end') {
      text = field === 'end'
        ? `Starting at **${prettyTime(s.start)}**. How long do you need it? Say an end time like \u201Cuntil 4pm\u201D or a length like \u201C2 hours\u201D.`
        : 'What time do you need it? For example **2pm to 4pm** or **9:00-11:30**.';
      if (field === 'end') chips.push(chip('1 hour', { message: '1 hour' }), chip('2 hours', { message: '2 hours' }), chip('3 hours', { message: '3 hours' }));
      else chips.push(chip('8am\u201310am', { message: '8am to 10am' }), chip('1pm\u20133pm', { message: '1pm to 3pm' }), chip('3pm\u20135pm', { message: '3pm to 5pm' }));
    } else if (field === 'people') {
      text = 'How many people will use the space?';
      chips.push(chip('10', { message: '10 people' }), chip('20', { message: '20 people' }), chip('30', { message: '30 people' }), chip('40', { message: '40 people' }));
    } else if (field === 'type') {
      text = 'What kind of space do you need?';
      chips.push(chip('Laboratory', { message: 'laboratory' }), chip('Classroom', { message: 'classroom' }), chip('Any type', { message: 'any' }));
    }
    return { replies: [T(text)], chips };
  }

  function echoSlots(s) {
    const bits = [];
    if (s.date) bits.push(prettyDate(s.date));
    if (s.start && s.end) bits.push(`${prettyTime(s.start)} \u2013 ${prettyTime(s.end)}`);
    if (s.people) bits.push(`${s.people} people`);
    if (s.type && s.type !== 'all') bits.push(s.type === 'laboratory' ? 'laboratory' : 'classroom');
    return bits.length ? `Got it: ${bits.join(' \u2022 ')}.` : '';
  }

  async function advanceBooking(req, state, pool, now, preface = '') {
    const s = state.slots;
    // sanity checks on what we have
    if (s.date && s.date < ymd(now)) { delete s.date; return { replies: [T('That date has already passed. Pick a date from today onward.'), ...askFor('date', s, now).replies], chips: askFor('date', s, now).chips }; }
    if (s.start && s.end && toMin(s.start) >= toMin(s.end)) { delete s.end; }
    if (s.date === ymd(now) && s.start && toMin(s.start) <= now.getHours() * 60 + now.getMinutes()) {
      delete s.start; delete s.end;
      const a = askFor('time', s, now);
      return { replies: [T('That time has already passed today. Please choose a later time.'), ...a.replies], chips: a.chips };
    }
    const need = missing(s);
    if (need) {
      state.step = need === 'end' ? 'time' : need;
      const a = askFor(need, s, now);
      const echo = preface || echoSlots(s);
      return { replies: [...(echo ? [T(echo)] : []), ...a.replies], chips: [...a.chips, chip('Cancel', { action: 'reset', kind: 'danger' })] };
    }
    // all set: search
    state.step = 'pick';
    const rooms = await searchRooms(pool, s);
    const cards = rooms.map(roomCard);
    state.offered = rooms.map(r => r.id);
    if (!rooms.length) {
      return {
        replies: [T(`I couldn't find a free ${s.type === 'laboratory' ? 'laboratory' : s.type === 'room' ? 'classroom' : 'space'} for ${s.people} people on ${prettyDate(s.date)}, ${prettyTime(s.start)} \u2013 ${prettyTime(s.end)}. Spaces are bookable between each room's opening and closing hours, and cannot overlap an existing request.`)],
        chips: [chip('Try Picking a Slot', { href: '/search.php' }), chip('Try another time', { action: 'change', value: 'time' }), chip('Another date', { action: 'change', value: 'date' }), chip('Any type', { action: 'set_type', value: 'all' }), chip('Fewer people', { action: 'change', value: 'people' }), chip('Start over', { action: 'reset', kind: 'danger' })]
      };
    }
    return {
      replies: [
        T(`${preface || echoSlots(s)}\nHere ${rooms.length === 1 ? 'is the only free space' : `are ${rooms.length} free spaces`} for that slot. Tap **Reserve** on the one you want.`),
        { type: 'rooms', rooms: cards }
      ],
      chips: [chip('Change time', { action: 'change', value: 'time' }), chip('Change date', { action: 'change', value: 'date' }), chip('Cancel', { action: 'reset', kind: 'danger' })]
    };
  }

  async function pickRoom(req, state, pool, now, roomId) {
    const [rr] = await pool.execute('SELECT r.*,b.name building_name FROM rooms r JOIN buildings b ON b.id=r.building_id WHERE r.id=?', [roomId]);
    const room = rr[0];
    const err = await validateBooking(pool, room, state.slots, now);
    if (err) { state.step = 'pick'; return { replies: [T(err + ' Let\u2019s pick another option.')], chips: [chip('Show rooms again', { action: 'search' }), chip('Cancel', { action: 'reset', kind: 'danger' })] }; }
    state.slots.room_id = room.id;
    const user = await currentUser(req);
    if (!user) {
      state.step = 'needs_login';
      return {
        replies: [T(`**${room.name}** is free for that slot. To reserve it you need to be logged in first.\n\n[Log in](/login.php) or [create an account](/register.php), then open this chat again and tap **Continue booking**.`)],
        chips: [chip('Log in', { href: '/login.php', kind: 'primary' }), chip('Sign up', { href: '/register.php' })],
        draft: { ...state.slots }
      };
    }
    state.step = 'purpose';
    return {
      replies: [T(`Good choice: **${room.name}**, ${room.building_name}. What is the purpose of this reservation? (for example \u201CMidterm review\u201D or \u201CThesis defense\u201D)`)],
      chips: [chip('Class lecture', { message: 'Class lecture' }), chip('Group study', { message: 'Group study' }), chip('Laboratory activity', { message: 'Laboratory activity' }), chip('Cancel', { action: 'reset', kind: 'danger' })]
    };
  }

  async function confirmBooking(req, state, pool, now) {
    const user = await currentUser(req);
    if (!user) return { replies: [T('Please log in first, then try again.')], chips: [chip('Log in', { href: '/login.php', kind: 'primary' })] };
    const s = state.slots;
    const [rr] = await pool.execute('SELECT r.*,b.name building_name FROM rooms r JOIN buildings b ON b.id=r.building_id WHERE r.id=?', [s.room_id]);
    const room = rr[0];
    const err = await validateBooking(pool, room, s, now);
    if (err) { state.step = 'pick'; return { replies: [T(err)], chips: [chip('Show rooms again', { action: 'search' }), chip('Start over', { action: 'reset', kind: 'danger' })] }; }
    const no = makeNo('RES');
    const conn = await pool.getConnection();
    let reservationId;
    try {
      await conn.beginTransaction();
      const [result] = await conn.execute(
        'INSERT INTO reservations(reservation_no,user_id,room_id,reservation_date,start_time,end_time,purpose,activity,people_count,subject_course,instructor,department,special_requirements) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',
        [no, user.id, room.id, s.date, s.start, s.end, String(s.purpose).slice(0, 255), null, s.people, null, null, null, null]);
      reservationId = result.insertId;
      await conn.commit();
    } catch (e) { await conn.rollback(); throw e; } finally { conn.release(); }
    await audit(req, 'reservation_created', no + ' (via assistant)');
    await notifyUser(user.id, 'Reservation submitted', `Your reservation ${no} is pending approval.`, 'Reservation');
    state.slots = {}; state.step = null; state.offered = null;
    return {
      replies: [T(`Done! Your request **${no}** for **${room.name}** on ${prettyDate(s.date)} (${prettyTime(s.start)} \u2013 ${prettyTime(s.end)}) is now **pending approval**. Reservations are free; you\u2019ll get a notification once it\u2019s reviewed.`)],
      chips: [
        chip('My reservations', { href: '/reservations.php' }),
        chip('Reserve another', { message: 'I want to reserve a room' })
      ],
      done: true
    };
  }

  /* --- other answers --- */
  async function answer(intent, req, state, pool, now, text) {
    const user = await currentUser(req);
    const first = user && user.name ? String(user.name).split(' ')[0] : '';
    switch (intent) {
      case 'greet':
        return { replies: [T(`Hi${first ? ' ' + first : ''}! I\u2019m the CampuSlot assistant. I can find a free room or laboratory and reserve it for you, or answer questions about free reservations and approvals. What would you like to do?`)], chips: MAIN_CHIPS() };
      case 'thanks':
        return { replies: [T('You\u2019re welcome! Anything else I can help with?')], chips: MAIN_CHIPS().slice(0, 3) };
      case 'bye':
        return { replies: [T('Okay, see you! I\u2019ll be right here if you need a room.')], chips: [] };
      case 'help':
        return { replies: [T('Here\u2019s what I can do:\n- Find free rooms and labs for a date, time, and group size\n- Reserve one for you (you need to be logged in)\n- Show or cancel your reservations\n- Explain that reservations are free, and help with approvals and operating hours')], chips: MAIN_CHIPS() };
      case 'about':
        return { replies: [T('CampuSlot is a free reservation platform for classrooms and laboratories. You search for an available space, submit a request, and get notified once it\u2019s approved.')], chips: MAIN_CHIPS() };
      case 'how':
        return { replies: [T('It takes three steps:\n- **Search**: filter by building, room type, date and time\n- **Select**: pick a room that fits your group\n- **Reserve**: submit your details for approval\n\nReservations are free. I can help you with the first three steps right now.')], chips: [chip('Reserve a room', { message: 'I want to reserve a room', kind: 'primary' }), chip('Is reservation free?', { message: 'How much does it cost?' })] };
      case 'price': {
        return { replies: [T('Room and laboratory reservations are free. No payment is required.')], chips: [chip('Reserve a room', { message: 'I want to reserve a room', kind: 'primary' })] };
      }
      case 'payment':
        return { replies: [T('Reservations are free, so there are no invoices or payments to submit. You can track your request under My Reservations.')], chips: [chip('My reservations', { href: '/reservations.php' })] };
      case 'hours': {
        const [[r]] = await pool.query("SELECT TIME_FORMAT(MIN(operating_start),'%H:%i') a,TIME_FORMAT(MAX(operating_end),'%H:%i') b FROM rooms WHERE status='available'");
        const span = r && r.a ? `${prettyTime(r.a)} to ${prettyTime(r.b)}` : '7:00 AM to 9:00 PM';
        return { replies: [T(`Rooms can be booked between ${span}. Each room has its own operating window, so I only show spaces that are open for the time you choose.`)], chips: [chip('Find a room', { message: 'I want to reserve a room', kind: 'primary' })] };
      }
      case 'buildings': {
        const b = await loadBuildings(pool);
        if (!b.length) return { replies: [T('No buildings are listed yet.')], chips: [] };
        return { replies: [T('Buildings you can book in:\n' + b.map(x => `- **${x.name}** (${x.room_count} bookable space${x.room_count == 1 ? '' : 's'})`).join('\n'))], chips: [chip('Browse buildings', { href: '/buildings.php' }), chip('Reserve a room', { message: 'I want to reserve a room', kind: 'primary' })] };
      }
      case 'spaces': {
        const [rows] = await pool.query("SELECT CASE WHEN LOWER(COALESCE(room_type,'')) LIKE '%laboratory%' THEN 'Laboratories' ELSE 'Classrooms' END k,COUNT(*) n,MIN(capacity) lo,MAX(capacity) hi FROM rooms WHERE status='available' GROUP BY k");
        if (!rows.length) return { replies: [T('There are no spaces available at the moment.')], chips: [] };
        return { replies: [T('Currently bookable:\n' + rows.map(x => `- **${x.k}**: ${x.n} (seats ${x.lo}\u2013${x.hi})`).join('\n'))], chips: [chip('Reserve a room', { message: 'I want to reserve a room', kind: 'primary' }), chip('Browse buildings', { href: '/buildings.php' })] };
      }
      case 'approval':
        return { replies: [T('New requests start as **pending**. An administrator reviews them, and you\u2019ll see the result (approved or rejected) in your notifications and under My Reservations.')], chips: [chip('My reservations', { message: 'Show my reservations' }), chip('Notifications', { href: '/notifications.php' })] };
      case 'account':
        return { replies: [T(user ? 'You\u2019re logged in. You can update your details on your [profile](/profile.php) or change your password at [Change password](/change-password.php).' : 'You can [log in](/login.php) or [create an account](/register.php). If you forgot your password, please ask the system administrator to reset it.')], chips: user ? [chip('Profile', { href: '/profile.php' })] : [chip('Log in', { href: '/login.php', kind: 'primary' }), chip('Sign up', { href: '/register.php' })] };
      case 'notif':
        return { replies: [T('Approvals, rejections, and reminders appear in your [notifications](/notifications.php).')], chips: [chip('Open notifications', { href: '/notifications.php' })] };
      case 'feedback':
        return { replies: [T('You can [send feedback](/feedback.php) after a reservation, or [report an issue](/report-issue.php) with a room. You need to be logged in.')], chips: [chip('Send feedback', { href: '/feedback.php' }), chip('Report an issue', { href: '/report-issue.php' })] };
      case 'contact':
        return { replies: [T('For anything I can\u2019t answer, send a note through [feedback](/feedback.php) and the administrators will see it. Account problems (like a forgotten password) go to the system administrator.')], chips: [chip('Send feedback', { href: '/feedback.php' })] };
      case 'my_res':
        return listReservations(req, user, pool, false);
      case 'cancel_res':
        return listReservations(req, user, pool, true);
      default:
        return null;
    }
  }

  async function listReservations(req, user, pool, forCancel) {
    if (!user) return { replies: [T('Log in first and I can show your reservations.')], chips: [chip('Log in', { href: '/login.php', kind: 'primary' })] };
    const [rows] = await pool.execute(
      `SELECT r.id,r.reservation_no,DATE_FORMAT(r.reservation_date,'%Y-%m-%d') d,TIME_FORMAT(r.start_time,'%H:%i') s,TIME_FORMAT(r.end_time,'%H:%i') e,r.status,rm.name room_name
       FROM reservations r JOIN rooms rm ON rm.id=r.room_id
       WHERE r.user_id=? AND ${forCancel ? "r.status IN ('pending','approved') AND r.reservation_date>=CURDATE()" : "(r.reservation_date>=CURDATE() OR r.status IN ('pending','approved'))"}
       ORDER BY r.reservation_date,r.start_time LIMIT 6`, [user.id]);
    if (!rows.length) return { replies: [T(forCancel ? 'You have no upcoming reservations that can be cancelled.' : 'You have no upcoming reservations yet.')], chips: [chip('Reserve a room', { message: 'I want to reserve a room', kind: 'primary' })] };
    const list = { type: 'list', rows: rows.map(r => ({ title: `${r.room_name}`, sub: `${prettyDate(r.d)} \u2022 ${prettyTime(r.s)} \u2013 ${prettyTime(r.e)} \u2022 ${r.reservation_no}`, status: r.status })) };
    if (!forCancel) return { replies: [T('Here are your latest reservations:'), list], chips: [chip('Open all', { href: '/reservations.php' }), chip('Reserve a room', { message: 'I want to reserve a room', kind: 'primary' })] };
    return { replies: [T('Which reservation do you want to cancel?'), list], chips: [...rows.map(r => chip(`${r.d.slice(5)} \u2022 ${prettyTime(r.s)}`, { action: 'cancel_pick', value: r.id })), chip('Never mind', { action: 'reset' })] };
  }

  async function doCancel(req, user, pool, id) {
    if (!user) return { replies: [T('Please log in first.')], chips: [chip('Log in', { href: '/login.php', kind: 'primary' })] };
    id = Number(id) || 0;
    const [result] = await pool.execute("UPDATE reservations SET status='cancelled' WHERE id=? AND user_id=? AND status IN ('pending','approved') AND reservation_date >= CURDATE()", [id, user.id]);
    if (!result.affectedRows) return { replies: [T('I couldn\u2019t cancel that one. It may already be cancelled or in the past.')], chips: MAIN_CHIPS().slice(0, 3) };
    await audit(req, 'reservation_cancelled', `id ${id} (via assistant)`);
    return { replies: [T('Your reservation has been cancelled.')], chips: MAIN_CHIPS().slice(0, 3) };
  }

  /* --- main entry --- */
  async function handle(req) {
    const pool = getPool();
    const now = new Date();
    const body = req.body || {};
    const state = req.session.bot || (req.session.bot = { slots: {}, step: null });
    const user = await currentUser(req);
    const action = typeof body.action === 'string' ? body.action : '';
    let text = typeof body.message === 'string' ? body.message.replace(/\s+/g, ' ').trim().slice(0, 400) : '';

    /* chip / button actions */
    if (action) {
      switch (action) {
        case 'init': {
          const first = user && user.name ? String(user.name).split(' ')[0] : '';
          const out = { replies: [T(`Hi${first ? ' ' + first : ''}! I\u2019m the CampuSlot assistant. I can find a free room or lab and reserve it for you, or answer your questions.`)], chips: MAIN_CHIPS() };
          if (user && state.step && state.step !== 'needs_login' && state.slots.date) {
            out.chips.unshift(chip('Continue booking', { action: 'continue', kind: 'primary' }));
          }
          return out;
        }
        case 'reset': state.slots = {}; state.step = null; state.offered = null;
          return { replies: [T('No problem, I\u2019ve cleared that. What would you like to do next?')], chips: MAIN_CHIPS() };
        case 'continue':
          return advanceBooking(req, state, pool, now, 'Picking up where we left off.');
        case 'search':
          return advanceBooking(req, state, pool, now);
        case 'change': {
          const f = ['date', 'time', 'people'].includes(body.value) ? body.value : 'date';
          if (f === 'date') delete state.slots.date;
          if (f === 'time') { delete state.slots.start; delete state.slots.end; }
          if (f === 'people') delete state.slots.people;
          state.slots.room_id = undefined;
          return advanceBooking(req, state, pool, now);
        }
        case 'set_type':
          state.slots.type = 'all';
          return advanceBooking(req, state, pool, now);
        case 'pick_room': {
          const id = Number(body.value) || 0;
          if (!Array.isArray(state.offered) || !state.offered.includes(id)) return { replies: [T('That option has expired. Let me search again.')], chips: [chip('Search again', { action: 'search' })] };
          return pickRoom(req, state, pool, now, id);
        }
        case 'confirm':
          if (state.step !== 'confirm' || !state.slots.room_id) return { replies: [T('There\u2019s nothing to confirm yet. Tell me what you\u2019d like to reserve.')], chips: MAIN_CHIPS() };
          return confirmBooking(req, state, pool, now);
        case 'edit_purpose':
          state.step = 'purpose';
          return { replies: [T('Okay. What\u2019s the purpose of the reservation?')], chips: [chip('Cancel', { action: 'reset', kind: 'danger' })] };
        case 'resume': {
          // draft saved in the browser before login: re-validate every field, never trust it
          const d = body.value && typeof body.value === 'object' ? body.value : {};
          const s = {};
          if (isYmd(d.date)) s.date = d.date;
          if (isHm(d.start)) s.start = normHm(d.start);
          if (isHm(d.end)) s.end = normHm(d.end);
          if (Number.isInteger(+d.people) && +d.people > 0 && +d.people <= 500) s.people = +d.people;
          if (['laboratory', 'room', 'all'].includes(d.type)) s.type = d.type;
          state.slots = s; state.step = null;
          return advanceBooking(req, state, pool, now, 'Welcome back! Let\u2019s finish your booking.');
        }
        case 'cancel_pick':
          return doCancel(req, user, pool, body.value);
        default:
          return { replies: [T('Sorry, I didn\u2019t understand that button.')], chips: MAIN_CHIPS() };
      }
    }

    if (!text) return { replies: [T('Type a message or tap one of the options below.')], chips: MAIN_CHIPS() };
    const lower = text.toLowerCase();

    if (/^(cancel|stop|never ?mind|start over|reset|clear|exit|quit)$/.test(lower)) {
      state.slots = {}; state.step = null; state.offered = null;
      return { replies: [T('Okay, I\u2019ve stopped that. What would you like to do next?')], chips: MAIN_CHIPS() };
    }

    /* purpose answer */
    if (state.step === 'purpose') {
      if (text.length < 3) return { replies: [T('Please give a short purpose (at least a few letters).')], chips: [] };
      state.slots.purpose = text.slice(0, 255);
      state.step = 'confirm';
      const [rr] = await pool.execute('SELECT r.*,b.name building_name FROM rooms r JOIN buildings b ON b.id=r.building_id WHERE r.id=?', [state.slots.room_id]);
      const err = await validateBooking(pool, rr[0], state.slots, now);
      if (err) { state.step = 'pick'; return { replies: [T(err)], chips: [chip('Show rooms again', { action: 'search' })] }; }
      return {
        replies: [summaryOf(rr[0], state.slots)],
        chips: [chip('Confirm reservation', { action: 'confirm', kind: 'primary' }), chip('Change purpose', { action: 'edit_purpose' }), chip('Cancel', { action: 'reset', kind: 'danger' })]
      };
    }

    /* typed yes/no at the confirmation card */
    if (state.step === 'confirm' && state.slots.room_id) {
      if (/^(y|yes|yep|yeah|yup|confirm|ok|okay|sure|go ahead|book it|reserve it|proceed|oo|sige)\b/.test(lower)) return confirmBooking(req, state, pool, now);
      if (/^(n|no|nope|wait|change|edit)\b/.test(lower)) {
        return { replies: [T('No problem. What would you like to change?')], chips: [chip('Purpose', { action: 'edit_purpose' }), chip('Time', { action: 'change', value: 'time' }), chip('Date', { action: 'change', value: 'date' }), chip('Cancel', { action: 'reset', kind: 'danger' })] };
      }
    }

    const intent = detectIntent(lower);
    const inFlow = ['date', 'time', 'people', 'type', 'pick'].includes(state.step);
    const slots = extractSlots(text, now, { step: state.step });

    /* during booking: answers to our questions (or new details) update the slots */
    if (inFlow && (Object.keys(slots).length || ['cancel_res', 'my_res'].indexOf(intent) === -1 && !intent)) {
      if (Object.keys(slots).length) {
        // durationMin only matters if we know the start
        const base = state.slots;
        Object.assign(base, { ...slots, durationMin: undefined });
        if (slots.durationMin && base.start && !slots.end) base.end = fromMin(Math.min(toMin(base.start) + slots.durationMin, 24 * 60 - 1));
        const b = findBuilding(text, await loadBuildings(pool)); if (b) base.building_id = b.id;
        return advanceBooking(req, state, pool, now);
      }
      // not understood in context: re-ask politely
      const need = missing(state.slots);
      if (need) { const a = askFor(need, state.slots, now); return { replies: [T('Sorry, I didn\u2019t catch that.'), ...a.replies], chips: a.chips }; }
    }

    /* start a booking from a natural sentence */
    const slotKeys = Object.keys(slots).filter(k => k !== 'durationMin');
    const wantsBooking = intent === 'book' || (slotKeys.length >= 2 && [null, 'spaces', 'buildings'].indexOf(intent) > -1);
    if (wantsBooking && inFlow && state.step !== 'pick' && !slotKeys.length) return advanceBooking(req, state, pool, now);
    if (wantsBooking && intent !== 'my_res' && intent !== 'cancel_res') {
      state.slots = {};
      const b = findBuilding(text, await loadBuildings(pool));
      Object.assign(state.slots, { ...slots, durationMin: undefined });
      if (slots.durationMin && state.slots.start && !slots.end) state.slots.end = fromMin(Math.min(toMin(state.slots.start) + slots.durationMin, 24 * 60 - 1));
      if (b) state.slots.building_id = b.id;
      const opener = 'Sure, let\u2019s find you a space.';
      const r = await advanceBooking(req, state, pool, now);
      if (!Object.keys(slots).length) r.replies.unshift(T(opener));
      return r;
    }

    if (intent) {
      const out = await answer(intent, req, state, pool, now, text);
      if (out) return out;
    }

    return {
      replies: [T('I\u2019m not sure about that one. I can find and reserve a room, explain that reservations are free, or help with hours and approvals. You can also try a sentence like \u201CLab for 30 people tomorrow 2pm to 4pm\u201D.')],
      chips: MAIN_CHIPS()
    };
  }

  app.post('/api/chatbot', async (req, res) => {
    try {
      // same-origin only (JSON posts from other sites are already blocked by CORS; this is belt and braces)
      const origin = req.headers.origin;
      if (origin) {
        try { if (new URL(origin).host !== req.headers.host) return res.status(403).json({ error: 'forbidden' }); } catch (e) { return res.status(403).json({ error: 'forbidden' }); }
      }
      const key = req.sessionID || req.ip;
      const nowMs = Date.now();
      const hits = (RATE.get(key) || []).filter(t => nowMs - t < 10000);
      if (hits.length >= 20) return res.status(429).json({ replies: [{ type: 'text', text: 'You\u2019re sending messages very quickly. Please wait a few seconds.' }], chips: [] });
      hits.push(nowMs); RATE.set(key, hits);
      if (RATE.size > 5000) RATE.clear();

      const out = await handle(req);
      if (req.session.bot && req.session.bot.slots && !out.draft && req.session.bot.step && req.session.bot.step !== 'confirm') {
        // expose a safe draft so the browser can restore it after login (which resets the server session)
        const { date, start, end, people, type } = req.session.bot.slots;
        if (date || start || people) out.draft = { date, start, end, people, type };
      }
      if (out.done) out.draft = null;
      res.json(out);
    } catch (err) {
      console.error('Chatbot error:', err);
      res.status(500).json({ replies: [{ type: 'text', text: 'Something went wrong on my side. Please try again in a moment, or use the Availability page.' }], chips: [{ label: 'Open availability', href: '/search.php' }] });
    }
  });

  // exported for tests
  return { extractSlots, extractDate, extractTimes, extractPeople, detectIntent };
};

module.exports.__test = { extractSlots, extractDate, extractTimes, extractPeople, detectIntent, extractType };
