# 烤全羊资源站

在线地址：https://xn--15q708eq7j.xn--0iv.gay （烤全羊.是.gay）
后端地址：https://roastwholelamb-resourcewebsite.netlify.app （Netlify Functions）

一个能上传、能下载的资源站。文件不在浏览器里，而是存在这个仓库的 `files/` 目录下，提交记录就是完整的版本历史，换任何一台电脑登录后都能下载。

- 密码不是明文，服务端用 PBKDF2-SHA256 加盐哈希后才写入 `data/accounts.json`
- 注册需要填写邮箱并验证 6 位邮箱验证码（10 分钟有效、60 秒冷却）；邀请码固定为 `67679178`；找回密码也通过邮箱验证码重置，重置后旧登录凭证立即失效
- 登录凭证是服务端签名的，30 天有效，存在浏览器 localStorage 里，不会保存明文密码
- 单文件上限 20 MB：小于 3 MB 直接传；更大的文件前端会先 gzip 压一遍（压不动就不压），再按 3 MB 一片分片上传，后端按顺序拼回来，绕开 Netlify 单次请求 6 MB 的上限
- 唯一管理员账号 `thy2014`：可无视文件密码下载/预览，管理面板能看每个账号注册时的设备 IP 并封禁/解封；非管理员不能调用管理员接口

## 一、现在是什么状态

| 部分 | 位置 | 状态 |
| --- | --- | --- |
| 前端页面 | `index.html` `styles.css` `app.js` `config.js` | 已上线（GitHub Pages） |
| 后端 | `netlify/functions/api.mjs` → `shared/core.js` | 已上线（Netlify Functions，`/api/*`） |
| 存储 | `files/`（文件）+ `data/index.json`（清单）+ `data/accounts.json`（用户） | 就绪 |

`config.js` 的 `apiBase` 已经指向 Netlify 站点；推到 `main` 后 GitHub Pages 和 Netlify 都会自动更新。

## 二、为什么需要一个后端

GitHub Pages 是纯静态托管，只能读，不能写仓库。

所以不能把 token 放进前端 JS 里——任何人 F12 就能拿到，然后清空你的仓库。正确做法是让一个很小的服务替你持有 token：前端只跟它对 HTTP，它再拿 token 去读写仓库。这就是 `shared/core.js`，整份代码不依赖任何框架和 npm 包。同一份 `shared/core.js` 外面包一层薄壳就能跑在 Netlify / Vercel / Cloudflare Worker / Deno 上：

| 平台 | 入口文件 |
| --- | --- |
| Netlify Functions（当前使用） | `netlify/functions/api.mjs` + `netlify.toml` |
| Vercel | `api/[...path].js` |
| Cloudflare Worker | `wrangler.jsonc`（`main` 直接指向 `shared/core.js`） |
| Deno Deploy | `deno/main.js` |

## 三、Netlify 部署（当前使用）

1. 建 token：GitHub → Settings → Developer settings → Personal access tokens → **Fine-grained tokens** → Generate new token。
   - Repository access 选 **Only select repositories**，只勾 `RoastWholeLamb-ResourceWebsite`
   - Permissions → Repository permissions → **Contents: Read and write**
   - 生成后复制那串 `github_pat_...`，只显示一次，先存好
2. Netlify → Add new app → Import an existing project → GitHub → 选 `RoastWholeLamb-ResourceWebsite`。
   `netlify.toml` 里已经写好：不跑构建、发布根目录、Functions 目录 `netlify/functions`。
3. 环境变量（Site configuration / 项目设置里加）：
   - `GH_TOKEN` = 第 1 步的 token（**勾选 Contains secret values / Secret**）
   - `MAX_FILE_MB` = `20`
4. 部署后打开 `https://<站点>.netlify.app/api/health`，应返回 `{"ok":true,"repo":"thy2014/RoastWholeLamb-ResourceWebsite","maxMB":20}`。
5. **把项目可见性改成公开**：否则匿名访问会 401 `Login Redirect`。
   新版面板：顶部 **Manage** → **Name and address** 页旁的 **General / Settings** → **Visitor access** → **Edit visibility** → 选 **Public**，Applies to 选 **Production and previews** → **Save**。
6. 把站点地址填进 `config.js` 的 `apiBase`（**结尾不要带斜杠**），提交。

可选变量：

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `GH_REPO` | `thy2014/RoastWholeLamb-ResourceWebsite` | 换仓库才需要改 |
| `GH_BRANCH` | `main` | 分支名 |
| `AUTH_SECRET` | 由 `GH_TOKEN` 派生 | 登录凭证签名密钥，想单独控制就填一个随机串 |
| `ALLOWED_ORIGIN` | `*` | 建议填 `https://xn--15q708eq7j.xn--0iv.gay` |
| `MAX_FILE_MB` | `20` | 单文件上限（MB）；Netlify 流式响应上限 20 MB，别超过 20 |

管理员账号固定为 `thy2014`，不再使用 `ADMIN_USERS` 环境变量；管理员密码只以 PBKDF2 哈希保存在 `data/accounts.json`。

### 其他平台（备选）

- **Vercel**：Import Git Repository → 直接 Deploy（`api/[...path].js` 自动识别为 Serverless Function，内部调 `shared/core.js`）；加 `GH_TOKEN`、`MAX_FILE_MB` 后 Redeploy。注意 `*.vercel.app` 在国内可能打不开，且自定义域名需要父域 `_vercel` 的 TXT 验证。
- **Cloudflare Worker**：仓库根有 `wrangler.jsonc`，Worker 连 Git 仓库即可自动部署（`main` 为 `shared/core.js`）；加 `GH_TOKEN` 变量。注意 `*.workers.dev` 在国内可能被拦，自定义域名要求把根域接入 Cloudflare。

## 四、接口

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/health` | 后端是否配好，返回 repo 和单文件上限 |
| GET | `/api/list` | 资源清单 |
| POST | `/api/email/send-code` | `{email,purpose:"register"\|"reset",username}`，发送邮箱验证码；临时邮箱返回 400 `TEMP_EMAIL_BLOCKED` |
| POST | `/api/register` | `{username,password,email,code,invite}`，邮箱验证码通过后注册并返回登录凭证 |
| POST | `/api/login` | `{username,password}`，登录仍不需要邮箱验证码 |
| POST | `/api/password/reset` | `{username,email,code,newPassword}`，邮箱验证码重置密码并让旧 token 失效 |
| POST | `/api/rename` | 需登录，`{newUsername}`，重命名账号并返回新 token |
| POST | `/api/upload` | 需登录，一次传完：`{name,data(base64),category,gz,origSize,type}` |
| POST | `/api/upload/part` | 需登录，分片上传：`{id,index,total,data(base64)}`，每片 3 MB |
| POST | `/api/upload/complete` | 需登录，登记分片文件：`{id,name,category,total,size,gz,type}` |
| GET | `/api/download/:id` | 带正确文件名的下载 |
| DELETE | `/api/file/:id` | 需登录，只能删自己的（管理员可删任意；被封禁账号不能上传/删除） |
| GET | `/api/admin/users` | 需管理员，返回账号、注册 IP、最近登录、封禁状态、上传数（不含密码哈希） |
| POST | `/api/admin/ban` | 需管理员，`{username,banned,reason?}`，封禁或解封账号 |

### v2 精简备用接口（预留端口）

Netlify Functions 没有独立网络端口，所以用 `/api/v2/*` 作为**预先部署的最小备用入口**：后续新功能如果遇到 Netlify 积分用完无法部署，或者主 API 大改，这部分已经上线的基础能力仍能继续兜底。当前仅开放：

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/v2/health` | 备用接口健康检查与能力列表 |
| GET | `/api/v2/list`、`/api/v2/files` | 资源列表 |
| POST | `/api/v2/login` | 登录（注册仍只走主接口，避免绕过邮箱验证码） |
| POST | `/api/v2/upload` | 普通上传 |
| POST | `/api/v2/upload/part`、`/api/v2/upload/complete` | 分片上传 |
| GET | `/api/v2/download/:id` | 下载 |
| GET | `/api/v2/intro/:id` | 文件介绍 |
| DELETE | `/api/v2/file/:id` | 删除自己的文件 |

其他 `/api/v2/*` 路由（包括 `/api/v2/account`、`/api/v2/newyear/presence`）暂时返回 `501` 和 `新后端暂未开放` 的占位 JSON。

### 邮箱验证码与风控

- 发送入口统一调用 `shared/email-policy.js`：拦截 `10minutemail`、`guerrillamail`、`mailinator`、`yopmail`、`1secmail`、`temp-mail`、`sharklasers`、`dropmail`、`linshiyouxiang` 等临时邮箱及其子域名；QQ、163、126、搜狐、Gmail、Outlook、Foxmail 等常用邮箱允许通过。
- 验证码 6 位数字，10 分钟过期，单邮箱 60 秒冷却且每日最多 8 次，单 IP 每小时最多 20 次，全站每日最多 400 次；错误 5 次后需重新发送。验证码只存 HMAC 摘要，不存明文。
- 搜狐免费邮箱存在每日发信限额与反垃圾风控，实际可达发信量可能低于 200～500 封/天；发送失败会重试一次并返回 `MAIL_SEND_FAILED`。

## 五、文件结构

```
index.html                 页面
styles.css                 样式
app.js                     前端逻辑（原生 JS，无构建）
admin.js / admin.css       管理员模式面板、上传者 IP 与封禁操作
config.js                  站点名、apiBase 等配置
newyear.js / newyear.css   每年 12 月 31 日 18:00 的跨年倒计时（纯前端，零点自动收起）
CNAME                      自定义域名，别删
data/index.json            资源清单
data/accounts.json         用户表（只存盐和哈希）
files/.gitkeep             上传的文件放这
files/.parts/<id>/<n>.part 大文件的分片（3 MB 一片，下载时按顺序流式拼接）
shared/core.js             后端全部逻辑（无依赖）
shared/v2.js               /api/v2/* 精简备用接口（上传、列表、下载等）
shared/email-policy.js     邮箱验证码发送策略：拦截临时邮箱/一次性邮箱
shared/mail-config.js      搜狐邮箱 SMTP 配置（按用户要求硬编码，不走环境变量）
shared/smtp.mjs            搜狐邮箱 SMTP TLS 发信客户端（Netlify Functions 使用）
email-auth.js / email-auth.css 注册邮箱验证码、找回密码前端界面与本地临时邮箱预检
netlify.toml               Netlify 配置
netlify/functions/api.mjs  Netlify Functions 入口（/api/*）
api/[...path].js           Vercel 转发入口
deno/main.js               Deno Deploy 入口
wrangler.jsonc             Cloudflare Worker 配置
tests/api.test.mjs         本地单元测试（node tests/api.test.mjs）
```

## 六、排错

| 现象 | 原因 |
| --- | --- |
| 顶部一直有「接口未接」提示 | `config.js` 里 `apiBase` 没填，或填错（多了斜杠、少了 https） |
| 匿名访问返回 401 `Login Redirect` | Netlify 项目可见性还是 Private，去 Visitor access 改 Public |
| `/api/health` 返回 `ok:false` | 没加 `GH_TOKEN`，或没勾 Secret，或改完环境变量没有重新部署 |
| 上传报 401 | 登录过期（30 天），重新登录 |
| 上传报 404 / `Not Found` | `GH_REPO` 写错，或者 token 没勾选这个仓库的 Contents 权限 |
| 上传报 413 | 超过 `MAX_FILE_MB` |
| 上传 10 MB 以上失败 | 确认 Netlify 环境变量 `MAX_FILE_MB` 已改成 `20` 并重新部署 |
| 页面能打开但样式是旧的 | 浏览器缓存，强刷一次（Ctrl/Cmd + Shift + R） |