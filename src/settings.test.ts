import { secretsToSend } from './settings';

describe('secretsToSend', () => {
  it('leaves untouched secrets out so they are not overwritten', () => {
    expect(secretsToSend({}, {})).toEqual({});
  });

  it('sends typed values trimmed and clears reset ones', () => {
    expect(secretsToSend({ twilioAuthToken: ' abc ' }, { elevenApiKey: true })).toEqual({
      twilioAuthToken: 'abc',
      elevenApiKey: '',
    });
  });

  it('ignores unknown keys', () => {
    expect(secretsToSend({ other: 'x' }, {})).toEqual({});
  });
});
