import assert from 'node:assert/strict'
import test from 'node:test'
import { pushEndpoint } from '../supabase/functions/study-push/endpoint.ts'

test('sends only to recognized browser push providers', () => {
  for (const endpoint of ['https://fcm.googleapis.com/fcm/send/abc', 'https://web.push.apple.com/token', 'https://updates.push.services.mozilla.com/wpush/v2/token']) assert.equal(pushEndpoint(endpoint), true)
  for (const endpoint of [
    'http://fcm.googleapis.com/send/abc', 'https://fcm.googleapis.com.example.test/token',
    'https://fcm.googleapis.com@other.test/token', 'https://fcm.googleapis.com:8080/token',
    'https://127.0.0.1/token',
  ]) assert.equal(pushEndpoint(endpoint), false)
})
