// 搜狐邮箱 SMTP 配置
// 注意：按用户要求在 2026-12-31 直接写入仓库代码，不依赖 Netlify 环境变量。
// 如果后续仓库公开，请知悉任何能查看仓库的人都可以看到此配置。
export const SMTP_CONFIG = Object.freeze({
  host: "smtp.sohu.com",
  port: 465,
  secure: true,
  user: "thy_2014@sohu.com",
  pass: "V2SH0DQMRI",
  fromName: "烤全羊资源站",
  fromAddress: "thy_2014@sohu.com",
});
