const test = require('node:test');
const assert = require('node:assert/strict');
const { detectImageMime, verifyImageUpload } = require('../image-upload');

test('recognizes PNG signatures', () => {
  assert.equal(detectImageMime(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), 'image/png');
});

test('recognizes JPEG signatures', () => {
  assert.equal(detectImageMime(Buffer.from([0xff, 0xd8, 0xff, 0x00])), 'image/jpeg');
});

test('recognizes both supported GIF signatures', () => {
  assert.equal(detectImageMime(Buffer.from('GIF87a', 'ascii')), 'image/gif');
  assert.equal(detectImageMime(Buffer.from('GIF89a', 'ascii')), 'image/gif');
});

test('recognizes WebP signatures', () => {
  assert.equal(detectImageMime(Buffer.from('RIFFxxxxWEBP', 'ascii')), 'image/webp');
});

test('rejects HTML content even if a client labels it as an image', () => {
  assert.equal(detectImageMime(Buffer.from('<script>alert(1)</script>')), null);
});

test('requires the declared MIME type to match the file signature', () => {
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.equal(verifyImageUpload(png, 'image/png'), 'image/png');
  assert.equal(verifyImageUpload(png, 'image/jpeg'), null);
});

test('rejects missing and non-buffer content', () => {
  assert.equal(detectImageMime(null), null);
  assert.equal(detectImageMime('image data'), null);
});
