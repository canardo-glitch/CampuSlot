const test = require('node:test');
const assert = require('node:assert/strict');
const { createRegistrationEmailSender } = require('../registration-email');

test('requires SMTP settings instead of silently skipping verification delivery', async () => {
  const sendEmail = createRegistrationEmailSender({});

  await assert.rejects(sendEmail({
    to: 'person@example.com',
    code: '123456'
  }), error => error.code === 'SMTP_NOT_CONFIGURED');
});
