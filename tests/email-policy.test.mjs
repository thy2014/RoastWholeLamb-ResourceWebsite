import assert from "node:assert/strict";
import {
  checkEmailForVerification,
  isTemporaryEmailDomain,
  normalizeEmail,
} from "../shared/email-policy.js";

let passed = 0;
const check = (name, cond) => {
  assert.ok(cond, name);
  passed++;
  console.log("  ✓ " + name);
};

console.log("邮箱策略测试");
check("普通 QQ 邮箱允许", checkEmailForVerification("123456@qq.com").ok === true);
check("163 邮箱允许", checkEmailForVerification("user.name@163.com").ok === true);
check("搜狐邮箱允许", checkEmailForVerification("thy_2014@sohu.com").ok === true);
check("Gmail 允许", checkEmailForVerification("abc@gmail.com").ok === true);
check("Outlook 允许", checkEmailForVerification("abc@outlook.com").ok === true);
check("Foxmail 允许", checkEmailForVerification("abc@foxmail.com").ok === true);
check("大写自动规范化", normalizeEmail("  TEST@QQ.COM ") === "test@qq.com");

for (const domain of [
  "10minutemail.com",
  "guerrillamail.com",
  "mailinator.com",
  "yopmail.com",
  "1secmail.com",
  "temp-mail.org",
  "sharklasers.com",
  "dropmail.me",
  "linshiyouxiang.net",
  "sub.mailinator.com",
]) {
  check("拦截临时邮箱 " + domain, isTemporaryEmailDomain(domain) === true);
  const r = checkEmailForVerification("test@" + domain);
  check("发送检查拒绝 " + domain, r.ok === false && r.code === "TEMP_EMAIL_BLOCKED");
}

check("非法格式拒绝", checkEmailForVerification("not-an-email").code === "INVALID_EMAIL");
check("缺少域名拒绝", checkEmailForVerification("a@b").code === "INVALID_EMAIL");
check("空值拒绝", checkEmailForVerification("").code === "INVALID_EMAIL");

console.log(`\n全部通过：${passed} 项`);
