import assert from 'node:assert/strict';
import test from 'node:test';
import { ACCESS_CONFIG, createAccessRecorder } from '../access-counter.mjs';

test('アクセスを tangram-maker として文書ごとに一度だけ記録する', () => {
  const calls = [];
  const send = (...args) => calls.push(args);
  const record = createAccessRecorder(send);

  record();
  record();
  assert.deepEqual(calls, [[`${ACCESS_CONFIG.endpoint}?app=tangram-maker`, {
    method: 'GET', mode: 'no-cors', cache: 'no-store', credentials: 'omit', keepalive: true
  }]]);

  createAccessRecorder(send)();
  assert.equal(calls.length, 2);
});

test('同期例外と通信失敗を隔離し、再送しない', async () => {
  for (const fail of [() => { throw new Error('offline'); }, () => Promise.reject(new Error('offline'))]) {
    let attempts = 0;
    const record = createAccessRecorder(() => {
      attempts++;
      return fail();
    });
    assert.doesNotThrow(record);
    await Promise.resolve();
    record();
    assert.equal(attempts, 1);
  }
});
