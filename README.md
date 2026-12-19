# 烤全羊资源站

在线地址：https://xn--15q708eq7j.xn--0iv.gay （烤全羊.是.gay）
后端地址：https://roastwholelamb-resourcewebsite.netlify.app （Netlify Functions）

一个能上传、能下载的资源站。文件不在浏览器里，而是存在这个仓库的 `files/` 目录下，提交记录就是完整的版本历史，换任何一台电脑登录后都能下载。

- 密码不是明文，服务端用 PBKDF2-SHA256 加盐哈希后才写入 `data/accounts.json`
- 注册不需要邮箱，起个用户名 + 密码就行
- 登录凭证是服务端签名的，30 天有效，存在浏览器 localStorage 里，不会保存明文密码
- 单文件上限 20 MB：小于 3 MB 直接传；更大的文件前端会先 gzip 压一遍（压不动就不压），再按 3 MB 一片分片上传，后端按顺序拼回来，绕开 Netlify 单次请求 6 MB 的上限
- 上传时能顺手写「简介」和「介绍」：简介一句话，直接显示在文件卡片上；介绍是 Markdown（支持标题、列表、表格外的常见语法、链接、图片），单独存成 `files/.intros/<id>.md`，点一下文件卡片就弹窗渲染出来

## 一、现在是什么状态

| 部分 | 位置 | 状态 |
| --- | --- | --- |
| 前端页面 | `index.html` `styles.css` `intro.css` `app.js` `config.js` | 已上线（GitHub Pages） |
| 后端 | `netlify/functions/api.mjs` → `shared/core.js` | 已上线（Netlify Functions，`/api/*`） |
| 存储 | `files/`（文件）+ `files/.intros/`（介绍 .md）+ `data/index.json`（清单）+ `data/accounts.json`（用户） | 就绪 |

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
| `ADMIN_USERS` | 空 | 逗号分隔的站长用户名，可以删任何人的资源 |

### 重新部署 / 排查没更新

推到 `main` 后 Netlify 正常会自动拉最新代码重新部署（一分钟左右）。如果线上 `/api/intro/任意id` 还返回「接口不存在」，说明新部署没完成：

1. 打开 Netlify 项目 → 右上 **Build and deploy** → **Deploys** 页，看最上面一条 deploy 的状态：
   - **Building / Queued**：还在跑或排队，等一会；
   - **Failed**：点标题进去看 log，修完重新 push；
   - 最上面一条还是旧提交：说明这次 push 没触发构建，在该条 deploy 右侧菜单里点 **Retry deploy**（或页面上的 Trigger deploy），不要勾 Clear build cache。
2. 也可以在仓库里改任意一个小文件（比如本 README）再 push 一次，重新触发构建。
3. 后端函数的代码是部署时打包的，环境变量改了也必须重新部署一次才生效。

### 其他平台（备选）

- **Vercel**：Import Git Repository → 直接 Deploy（`api/[...path].js` 自动识别为 Serverless Function，内部调 `shared/core.js`）；加 `GH_TOKEN`、`MAX_FILE_MB` 后 Redeploy。注意 `*.vercel.app` 在国内可能打不开，且自定义域名需要父域 `_vercel` 的 TXT 验证。
- **Cloudflare Worker**：仓库根有 `wrangler.jsonc`，Worker 连 Git 仓库即可自动部署（`main` 为 `shared/core.js`）；加 `GH_TOKEN` 变量。注意 `*.workers.dev` 在国内可能被拦，自定义域名要求把根域接入 Cloudflare。

## 四、接口

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/health` | 后端是否配好，返回 repo 和单文件上限 |
| GET | `/api/list` | 资源清单（带 `summary`、`intro` 字段） |
| POST | `/api/register` | `{username,password}`，直接注册并返回登录凭证 |
| POST | `/api/login` | `{username,password}` |
| POST | `/api/upload` | 需登录，一次传完：`{name,data(base64),category,gz,origSize,type,summary,intro}` |
| POST | `/api/upload/part` | 需登录，分片上传：`{id,index,total,data(base64)}`，每片 3 MB |
| POST | `/api/upload/complete` | 需登录，登记分片文件：`{id,name,category,total,size,gz,type,summary,intro}` |
| GET | `/api/intro/:id` | 取资源介绍：`{ok,md,summary}`，没有介绍时 `md` 为空串 |
| GET | `/api/download/:id` | 带正确文件名的下载 |
| DELETE | `/api/file/:id` | 需登录，只能删自己的（站长可删任意）；会一并删掉介绍 .md |

`summary` 最多 200 字，`intro` 最多 50000 字（Markdown 原文，后端会在末尾补一个换行存成 UTF-8）。

## 五、文件结构

```
index.html                 页面
styles.css                 主样式
intro.css                  简介 / 介绍 / 详情弹窗 / Markdown 排版样式
app.js                     前端逻辑（原生 JS，无构建，含轻量 Markdown 渲染）
config.js                  站点名、apiBase 等配置
CNAME                      自定义域名，别删
data/index.json            资源清单
data/accounts.json         用户表（只存盐和哈希）
files/.gitkeep             上传的文件放这
files/.parts/<id>/<n>.part 大文件的分片（3 MB 一片，下载时按顺序流式拼接）
files/.intros/<id>.md      资源介绍（Markdown 原文）
shared/core.js             后端全部逻辑（无依赖）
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
| 点卡片提示「介绍加载失败：接口不存在」 | 后端还是旧版部署，去 Netlify 看最新的 deploy 是否失败/没触发，重新部署一次 |
| 页面能打开但样式是旧的 | 浏览器缓存，强刷一次（Ctrl/Cmd + Shift + R） |
