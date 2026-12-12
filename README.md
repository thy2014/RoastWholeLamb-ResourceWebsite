# 烤全羊资源站

在线地址：https://xn--15q708eq7j.xn--0iv.gay （烤全羊.是.gay）

一个能上传、能下载的资源站。文件不在浏览器里，而是存在这个仓库的 `files/` 目录下，提交记录就是完整的版本历史，换任何一台电脑登录后都能下载。

- 密码不是明文，服务端用 PBKDF2-SHA256 加盐哈希后才写入 `data/accounts.json`
- 注册不需要邮箱，起个用户名 + 密码就行
- 登录凭证是服务端签名的，30 天有效，存在浏览器 localStorage 里，不会保存明文密码
- 单文件上限默认 20 MB
- **能用的前提：先把后端部署起来（第三步）**，GitHub Pages 只能读不能写

## 一、现在是什么状态

| 部分 | 位置 | 状态 |
| --- | --- | --- |
| 前端页面 | `index.html` `styles.css` `app.js` `config.js` | 已上线，能访问能下载 |
| 后端逻辑 | `shared/core.js`（一份代码，两种跑法） | 已写好，**还没部署** |
| 存储 | `files/`（文件）+ `data/index.json`（清单）+ `data/accounts.json`（用户） | 就绪 |

后端没部署时，页面顶部会有一条提示，浏览和下载照常，但注册和上传会提示「上传接口还没接上」。

## 二、为什么需要一个后端

GitHub Pages 是纯静态托管，只能读，不能写仓库。

所以不能把 token 放进前端 JS 里——任何人 F12 就能拿到，然后清空你的仓库。正确做法是让一个很小的服务替你持有 token：前端只跟它对 HTTP，它再拿 token 去读写仓库。这就是 `shared/core.js`，整份代码不依赖任何框架和 npm 包。

## 三、部署后端（大约 5 分钟，选一条路）

### 路线 A：Cloudflare Worker（推荐，国内访问也稳）

1. 建 token：GitHub → Settings → Developer settings → Personal access tokens → **Fine-grained tokens** → Generate new token。
   - Repository access 选 **Only select repositories**，只勾 `RoastWholeLamb-ResourceWebsite`
   - Permissions → Repository permissions → **Contents: Read and write**
   - 生成后复制那串 `github_pat_...`，只显示一次，先存好
2. 建 Worker：<https://dash.cloudflare.com> → Workers & Pages → Create → Worker → 随便起个名（比如 `lamb-api`）→ Deploy。
3. 编辑代码：点 Edit code，把整个编辑器内容删掉，把仓库里的 `shared/core.js` **全文**粘进去，Deploy。
   （这个文件末尾已经有 `export default { fetch }`，粘进去就是完整的 Worker，不用改任何东西。）
4. 加变量：Worker → Settings → Variables and Secrets → Add：
   - Name `GH_TOKEN`，值是你第 1 步的 token，类型选 **Secret**（加密）
   - 保存后重新 Deploy 一次，让变量生效
5. 自检：浏览器打开 `https://<你的-worker>.workers.dev/api/health`，应该看到 `{"ok":true,"repo":"thy2014/RoastWholeLamb-ResourceWebsite","maxMB":20}`。
   `ok` 是 `false` 就说明 token 没配对，或者变量没生效。
6. 把 Worker 地址填进 `config.js` 的 `apiBase`（例如 `https://lamb-api.你的子域.workers.dev`，**结尾不要带斜杠**），提交。
7. 等半分钟，打开站点，顶部的提示条应该消失，右上角能注册、能上传。

可选变量：

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `GH_REPO` | `thy2014/RoastWholeLamb-ResourceWebsite` | 换仓库才需要改 |
| `GH_BRANCH` | `main` | 分支名 |
| `AUTH_SECRET` | 由 `GH_TOKEN` 派生 | 登录凭证签名密钥，想单独控制就填一个随机串 |
| `ALLOWED_ORIGIN` | `*` | 建议填 `https://xn--15q708eq7j.xn--0iv.gay` |
| `MAX_FILE_MB` | `20` | 单文件上限 |
| `ADMIN_USERS` | 空 | 逗号分隔的站长用户名，可以删任何人的资源 |

### 路线 B：Vercel（不用记 Worker 语法）

1. Vercel 里 Import Git Repository，选 `RoastWholeLamb-ResourceWebsite`，框架选 Other，直接 Deploy。
   `api/[...path].js` 会被自动识别成 Serverless Function，它内部就是调 `shared/core.js`。
2. Project → Settings → Environment Variables 加 `GH_TOKEN`（其余可选同上），然后 Redeploy。
3. 自检 `https://<项目>.vercel.app/api/health`，把项目域名填进 `config.js` 的 `apiBase`。

## 四、接口

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/health` | 后端是否配好，返回 repo 和单文件上限 |
| GET | `/api/list` | 资源清单 |
| POST | `/api/register` | `{username,password}`，直接注册并返回登录凭证 |
| POST | `/api/login` | `{username,password}` |
| POST | `/api/upload` | 需 `Authorization: Bearer <token>`，`{name,data(base64),category}` |
| GET | `/api/download/:id` | 带正确文件名的下载 |
| DELETE | `/api/file/:id` | 需登录，只能删自己的（站长可删任意） |

## 五、文件结构

```
index.html            页面
styles.css            样式
app.js                前端逻辑（原生 JS，无构建）
config.js             站点名、apiBase 等配置
CNAME                 自定义域名，别删
data/index.json       资源清单
 data/accounts.json   用户表（只存盐和哈希）
files/.gitkeep        上传的文件放这
shared/core.js        后端全部逻辑（也是完整的 Cloudflare Worker）
api/[...path].js      Vercel 转发入口
```

## 六、排错

| 现象 | 原因 |
| --- | --- |
| 顶部一直有「接口未接」提示 | `config.js` 里 `apiBase` 没填，或填错（多了斜杠、少了 https） |
| `/api/health` 返回 `ok:false` | Worker 里 `GH_TOKEN` 没加、没存成 Secret，或者加完没重新 Deploy |
| 上传报 401 | 登录过期（30 天），重新登录 |
| 上传报 404 / `Not Found` | `GH_REPO` 写错，或者 token 没勾选这个仓库的 Contents 权限 |
| 上传报 413 | 超过 `MAX_FILE_MB`，大文件建议压一下再传 |
| 页面能打开但样式是旧的 | 浏览器缓存，强刷一次（Ctrl/Cmd + Shift + R） |
