/**
 * 邮箱验证码发送策略：拒绝临时邮箱 / 一次性邮箱域名。
 * 仅做本地静态规则 + 域名关键词判断，不依赖外部接口；普通个人、学校、公司邮箱可通过。
 */

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

// 常见临时邮箱 / 一次性邮箱域名（含子域名）
const TEMP_DOMAINS = new Set([
  "10minutemail.com", "10minutemail.net", "10minutemail.org",
  "20minutemail.com", "10mail.org", "20mail.it", "30minutemail.com",
  "guerrillamail.com", "guerrillamail.net", "guerrillamail.org", "guerrillamail.biz", "guerrillamailblock.com",
  "sharklasers.com", "grr.la", "spam4.me", "pokemail.net",
  "mailinator.com", "mailinator.net", "mailinator.org", "mailinator2.com", "mailsac.com",
  "yopmail.com", "yopmail.fr", "yopmail.net", "yopmail.org",
  "temp-mail.org", "temp-mail.io", "tempmail.com", "tempmail.net", "tempmail.org", "tempmailo.com",
  "temporarymail.com", "temporary-mail.net", "tempr.email", "tempinbox.com", "tempinbox.co",
  "throwawaymail.com", "throwaway.email", "trashmail.com", "trashmail.de", "trashmail.net",
  "trash-mail.com", "trash-email.com", "discard.email", "disposablemail.com",
  "fakeinbox.com", "mailnesia.com", "maildrop.cc", "mailcatch.com", "mailmetrash.com",
  "mail-temp.com", "mailtemp.net", "mailpoof.com", "mailbox52.ga", "mailbox.org.temp",
  "getnada.com", "nada.email", "getairmail.com", "airmail.cc",
  "dispostable.com", "mintemail.com", "spambox.us", "spambox.club",
  "mohmal.com", "mohmal.im", "burnermail.io", "burnermail.com",
  "1secmail.com", "1secmail.net", "1secmail.org", "1secmail.cc",
  "mail.tm", "mail.gw", "moakt.com", "emailondeck.com", "dropmail.me",
  "inboxkitten.com", "inboxbear.com", "mailforspam.com", "spamgourmet.com",
  "mytemp.email", "mytempemail.com", "tmpmail.org", "tmpmail.net", "tmpeml.com",
  "linshiyouxiang.net", "linshiyouxiang.com", "linshi-mail.com", "linshiyou.com",
  "owlmail.org", "mail7.io", "smailpro.com", "fexpost.com", "fexpost.org",
  "cock.li", "cock.email", "firemail.cc", "danwin1210.de", "wearelegion.net",
  "protonmail.com.temp", "safe-mail.net", "hmamail.com", "mailmetrash.com",
  "meltmail.com", "mytrashmail.com", "no-spam.ws", "nospamfor.us", "spamfree24.org",
  "spam.la", "spamavert.com", "spambog.com", "spamex.com", "spamgourmet.net",
  "trbvm.com", "trbvn.com", "uggsrock.com", "wegwerfmail.de", "wegwerfmail.net",
  "wh4f.org", "whitehatmail.com", "willhackforfood.biz", "wronghead.com",
]);

// 明显属于临时邮箱的域名关键词（命中整个域名或子域名即可）
const TEMP_DOMAIN_PATTERNS = [
  /(^|[.-])(10minutemail|20minutemail|30minutemail|minutemail)([.-]|$)/i,
  /(^|[.-])(temp-?mail|tempmail|tempinbox|tempr|tmpmail|tmpeml|temporary-?mail)([.-]|$)/i,
  /(^|[.-])(throwaway|trash-?mail|trash-?email|discardemail|disposable-?mail|fakeinbox)([.-]|$)/i,
  /(^|[.-])(mailinator|guerrillamail|sharklasers|yopmail|mailnesia|mailcatch|maildrop|mailsac)([.-]|$)/i,
  /(^|[.-])(getnada|nada\.email|dropmail|inboxkitten|1secmail|moakt|mail\.tm|mail\.gw)([.-]|$)/i,
  /(^|[.-])(burnermail|spambox|spamgourmet|mohmal|mailpoof|emailondeck)([.-]|$)/i,
  /(^|[.-])(linshiyouxiang|linshi-?mail|linshiyou|临时邮箱)([.-]|$)/i,
];

export function normalizeEmail(value) {
  return String(value || "").trim().toLowerCase().replace(/^mailto:/, "");
}

export function isTemporaryEmailDomain(domain) {
  const d = String(domain || "").trim().toLowerCase().replace(/\.$/, "");
  if (!d) return false;
  for (const blocked of TEMP_DOMAINS) {
    if (d === blocked || d.endsWith("." + blocked)) return true;
  }
  return TEMP_DOMAIN_PATTERNS.some((re) => re.test(d));
}

export function checkEmailForVerification(value) {
  const email = normalizeEmail(value);
  if (!email || email.length > 254 || !EMAIL_RE.test(email)) {
    return { ok: false, code: "INVALID_EMAIL", error: "邮箱格式不正确" };
  }
  const at = email.lastIndexOf("@");
  const local = email.slice(0, at);
  const domain = email.slice(at + 1);
  if (!local || local.length > 64 || domain.length > 253 || domain.indexOf(".") < 1) {
    return { ok: false, code: "INVALID_EMAIL", error: "邮箱格式不正确" };
  }
  if (isTemporaryEmailDomain(domain)) {
    return {
      ok: false,
      code: "TEMP_EMAIL_BLOCKED",
      error: "临时邮箱或不常用的一次性邮箱暂不支持发送验证码，请换用常用邮箱",
      domain,
    };
  }
  return { ok: true, email, domain };
}

export function assertEmailAllowed(value) {
  const result = checkEmailForVerification(value);
  if (!result.ok) {
    const err = new Error(result.error);
    err.code = result.code;
    err.status = 400;
    throw err;
  }
  return result;
}
