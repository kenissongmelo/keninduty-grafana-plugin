// Twilio Function for "press 1 to acknowledge". The .protected suffix makes
// Twilio reject requests that are not signed by your account.
exports.handler = async function (context, event, callback) {
  const response = new Twilio.twiml.VoiceResponse();
  try {
    if (event.Digits === '1' && /^[a-f0-9]{1,64}$/.test(event.incident || '')) {
      const documents = context.getTwilioClient().sync.v1.services(context.SYNC_SERVICE_SID).documents;
      await documents.create({ uniqueName: `ack-${event.incident}`, data: { digit: '1' }, ttl: 86400 });
      response.say({ language: 'en-US' }, 'Confirmed. OK.');
    }
    callback(null, response);
  } catch (error) {
    callback(error);
  }
};
