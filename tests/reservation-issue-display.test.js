const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const ejs = require('ejs');

const viewsRoot = path.join(__dirname, '..', 'views');

test('reservation details show a linked issue report and its status', async () => {
  const html = await ejs.renderFile(path.join(viewsRoot, 'reservation.ejs'), {
    page_title: 'Reservation Details',
    csrf: 'test-token',
    flash: {},
    user: null,
    userNavBadges: { notifications: 0 },
    isAdmin: false,
    r: {
      id: 17,
      reservation_no: 'RSV-0017',
      room_name: 'Computer Laboratory',
      room_number: '201',
      building_name: 'IT Building',
      reservation_date_display: '2026-11-20',
      start_time: '09:00:00',
      end_time: '10:00:00',
      purpose: 'Class activity',
      people_count: 25,
      status: 'completed',
      has_feedback: false,
      has_issue_report: true,
      issue_report_status: 'in_progress'
    },
    issueReport: {
      title: 'Broken projector',
      description: 'The projector would not turn on.',
      priority: 'high',
      status: 'in_progress',
      created_at: new Date('2026-11-20T04:00:00Z')
    }
  }, { root: viewsRoot });

  assert.match(html, /ISSUE REPORT/);
  assert.match(html, /Broken projector/);
  assert.match(html, /The projector would not turn on\./);
  assert.match(html, /in progress/);
  assert.match(html, /View issue report/);
});
