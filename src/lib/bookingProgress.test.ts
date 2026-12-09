import assert from 'node:assert/strict';
import test from 'node:test';
// @ts-expect-error Node's strip-types test runner imports the TypeScript source directly.
import { createBookingProgressResponse } from './bookingProgress.ts';

test('streams booking progress milestones before the completed result', async () => {
  const response = createBookingProgressResponse(async (report) => {
    report('uploading');
    report('verifying');
    report('finalizing');
    return Response.json({ bookingId: 'booking-1' });
  });
  const events = (await response.text()).trim().split('\n').map((line) => JSON.parse(line));

  assert.deepEqual(events.map((event) => event.type), ['progress', 'progress', 'progress', 'result']);
  assert.deepEqual(events.slice(0, 3).map((event) => event.step), ['uploading', 'verifying', 'finalizing']);
  assert.deepEqual(events[3].data, { bookingId: 'booking-1' });
});

test('hides server details and marks failed operations as uncertain', async () => {
  const response = createBookingProgressResponse(async () => Response.json(
    { error: 'private stack trace and database details' },
    { status: 500 },
  ));
  const event = JSON.parse(await response.text());

  assert.equal(event.type, 'error');
  assert.equal(event.uncertain, true);
  assert.match(event.message, /contact the studio before trying again/);
  assert.doesNotMatch(event.message, /private stack trace|database details/);
});