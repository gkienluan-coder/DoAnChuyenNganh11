// Twilio Programmable Messaging REST adapter. Never logs credentials or OTP.
const trim = (v) => String(v || "").trim();
export function smsConfigured(config = process.env) {
  return (
    /^AC[0-9a-f]{32}$/i.test(trim(config.TWILIO_ACCOUNT_SID)) &&
    Boolean(trim(config.TWILIO_AUTH_TOKEN)) &&
    Boolean(
      trim(config.TWILIO_SMS_FROM) ||
      /^MG[0-9a-f]{32}$/i.test(trim(config.TWILIO_MESSAGING_SERVICE_SID)),
    )
  );
}
export function createSmsSender({
  config = process.env,
  fetchImpl = fetch,
} = {}) {
  return async (to, otp) => {
    if (!smsConfigured(config)) throw new Error("SMS_NOT_CONFIGURED");
    if (!/^\+84[35789]\d{8}$/.test(to))
      throw new Error("SMS_VIETNAM_MOBILE_REQUIRED");
    if (!/^\d{6}$/.test(otp)) throw new Error("SMS_INVALID_OTP");
    const sid = trim(config.TWILIO_ACCOUNT_SID);
    const body = new URLSearchParams({
      To: to,
      Body: `So Thu Chi: Ma OTP cua ban la ${otp}. Het han sau 10 phut. Khong chia se ma nay.`,
    });
    const service = trim(config.TWILIO_MESSAGING_SERVICE_SID);
    if (service) body.set("MessagingServiceSid", service);
    else body.set("From", trim(config.TWILIO_SMS_FROM));
    const r = await fetchImpl(
      `https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`,
      {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(15000),
        headers: {
          Authorization:
            "Basic " +
            Buffer.from(`${sid}:${trim(config.TWILIO_AUTH_TOKEN)}`).toString(
              "base64",
            ),
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body,
      },
    );
    const d = await r.json().catch(() => ({}));
    // queued/accepted means provider acceptance, not proof that a handset received it.
    if (
      !r.ok ||
      !/^SM[0-9a-f]{32}$/i.test(d.sid || "") ||
      !["accepted", "queued", "sending", "sent", "delivered"].includes(d.status)
    )
      throw new Error("SMS_PROVIDER_REJECTED");
  };
}
export const sendResetSms = (to, otp) => createSmsSender()(to, otp);
