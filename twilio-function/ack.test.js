const test = require('node:test');
const assert = require('node:assert');
const { handler } = require('./ack.protected.js');

global.Twilio = {
  twiml: {
    VoiceResponse: class {
      said = [];
      say(_, text) {
        this.said.push(text);
      }
    },
  },
};

function context(created) {
  return {
    SYNC_SERVICE_SID: 'IS1',
    getTwilioClient: () => ({
      sync: { v1: { services: () => ({ documents: { create: async (doc) => created.push(doc) } }) } },
    }),
  };
}

const run = (event, created) =>
  new Promise((resolve, reject) => handler(context(created), event, (e, r) => (e ? reject(e) : resolve(r))));

test('pressing 1 records the acknowledgement', async () => {
  const created = [];
  const res = await run({ Digits: '1', incident: 'abc' }, created);
  assert.deepStrictEqual(created, [{ uniqueName: 'ack-abc', data: { digit: '1' }, ttl: 86400 }]);
  assert.match(res.said[0], /confirm/i);
});

test('other keys record nothing', async () => {
  const created = [];
  await run({ Digits: '2', incident: 'abc' }, created);
  await run({ Digits: '1', incident: '../x' }, created);
  assert.deepStrictEqual(created, []);
});
