/**
 * 搜狐邮箱 SMTP 发信客户端（仅 Netlify Functions / Node 环境使用）。
 * 采用 smtp.sohu.com:465 TLS 直连，账号与授权码来自 shared/mail-config.js（用户要求硬编码，不用环境变量）。
 * 注意：任何日志和报错都不要输出 SMTP 密码。
 */
import tls from "node:tls";
import { SMTP_CONFIG } from "./mail-config.js";

function encodeHeader(value) {
  return "=?UTF-8?B?" + Buffer.from(String(value || ""), "utf8").toString("base64") + "?=";
}

function wrapBase64(text) {
  const b64 = Buffer.from(String(text || ""), "utf8").toString("base64");
  return b64.replace(/.{1,76}/g, "$&\r\n").trimEnd();
}

function buildMessage({ to, subject, text }) {
  const from = SMTP_CONFIG.fromAddress || SMTP_CONFIG.user;
  const fromName = encodeHeader(SMTP_CONFIG.fromName || "烤全羊资源站");
  const domain = String(from).split("@")[1] || "sohu.com";
  const msgId = `<${Date.now().toString(36)}.${Math.random().toString(36).slice(2)}@${domain}>`;
  const date = new Date().toUTCString();
  return (
    `From: ${fromName} <${from}>\r\n` +
    `To: <${to}>\r\n` +
    `Subject: ${encodeHeader(subject)}\r\n` +
    `Date: ${date}\r\n` +
    `Message-ID: ${msgId}\r\n` +
    `MIME-Version: 1.0\r\n` +
    `Content-Type: text/plain; charset=UTF-8\r\n` +
    `Content-Transfer-Encoding: base64\r\n` +
    `\r\n` +
    wrapBase64(text)
  );
}

export function sendSmtpMail({ to, subject, text }) {
  return new Promise((resolve, reject) => {
    const host = SMTP_CONFIG.host;
    const port = Number(SMTP_CONFIG.port) || 465;
    if (!SMTP_CONFIG.user || !SMTP_CONFIG.pass) {
      reject(new Error("SMTP 配置不完整"));
      return;
    }
    let settled = false;
    let buffer = "";
    let partial = [];
    const waiters = [];
    let socket = null;

    const cleanup = () => {
      try {
        if (socket && !socket.destroyed) socket.destroy();
      } catch {}
    };
    const fail = (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      const e = err instanceof Error ? err : new Error(String(err || "SMTP 发送失败"));
      if (!e.smtpCode) e.smtpCode = "SMTP_ERROR";
      reject(e);
    };
    const done = (value) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(value);
    };
    const feed = (chunk) => {
      buffer += chunk;
      let idx;
      while ((idx = buffer.indexOf("\r\n")) >= 0) {
        const line = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 2);
        partial.push(line);
        if (/^\d{3} /.test(line)) {
          const resp = { code: Number(line.slice(0, 3)), text: partial.join("\n") };
          partial = [];
          const waiter = waiters.shift();
          if (waiter) waiter.resolve(resp);
        }
      }
    };
    const nextResponse = (stage) =>
      new Promise((res, rej) => {
        const timer = setTimeout(() => rej(Object.assign(new Error(`SMTP 等待响应超时（${stage}）`), { smtpCode: "SMTP_TIMEOUT" })), 15000);
        waiters.push({
          resolve: (r) => {
            clearTimeout(timer);
            res(r);
          },
          reject: (e) => {
            clearTimeout(timer);
            rej(e);
          },
        });
      });
    const write = (text) => {
      socket.write(text);
    };
    const expect = async (stage, allowed) => {
      const resp = await nextResponse(stage);
      const ok = Array.isArray(allowed) ? allowed.includes(resp.code) : resp.code === allowed;
      if (!ok) {
        const err = new Error(`SMTP ${stage} 失败（${resp.code}）`);
        err.smtpCode = `SMTP_${stage.toUpperCase()}`;
        throw err;
      }
      return resp;
    };

    try {
      socket = tls.connect(
        {
          host,
          port,
          servername: host,
          rejectUnauthorized: true,
        },
        async () => {
          try {
            await expect("greeting", 220);
            write("EHLO lamb-resource-site\r\n");
            await expect("ehlo", 250);
            write("AUTH LOGIN\r\n");
            await expect("auth", 334);
            write(Buffer.from(SMTP_CONFIG.user, "utf8").toString("base64") + "\r\n");
            await expect("auth-user", 334);
            write(Buffer.from(SMTP_CONFIG.pass, "utf8").toString("base64") + "\r\n");
            await expect("auth-pass", 235);
            write(`MAIL FROM:<${SMTP_CONFIG.fromAddress || SMTP_CONFIG.user}>\r\n`);
            await expect("mail-from", 250);
            write(`RCPT TO:<${to}>\r\n`);
            await expect("rcpt-to", [250, 251]);
            write("DATA\r\n");
            await expect("data", 354);
            const msg = buildMessage({ to, subject, text }).replace(/\r\n\./g, "\r\n..");
            write(msg + "\r\n.\r\n");
            await expect("data-end", 250);
            write("QUIT\r\n");
            done({ ok: true });
          } catch (err) {
            fail(err);
          }
        },
      );
      socket.setTimeout(20000, () => fail(Object.assign(new Error("SMTP 连接超时"), { smtpCode: "SMTP_TIMEOUT" })));
      socket.on("data", feed);
      socket.on("error", (err) => fail(err));
      socket.on("close", () => {
        if (!settled) fail(Object.assign(new Error("SMTP 连接已关闭"), { smtpCode: "SMTP_CLOSED" }));
      });
    } catch (err) {
      fail(err);
    }
  });
}
