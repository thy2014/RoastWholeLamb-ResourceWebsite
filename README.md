# 烤全羊资源站

域名：<https://xn--15q708eq7j.xn--0iv.gay>（烤全羊.是.gay）

能上传、能下载的资源站。文件存在仓库里，不在浏览器缓存里，换台电脑、清个缓存都还在。

## 链路

```
浏览器
  ├─ 页面 / 列表 / 下载  ← GitHub Pages（静态托管，就是你绑的域名）
  └─ 注册 / 登录 / 上传 / 删除 ← 一个很小的后端，拿着 token 帮你写仓库
```

- **下载**：谁都能下，不用登录。
- **注册 / 登录**：只要用户名 + 密码，不要邮箱、不要验证码。
- **上传 / 删除**：登录后才能做，只能删自己传的（站长可删任何人的）。

为什么写操作要后端：GitHub Pages 是只读的。前端直接带 token 写仓库，按 F12 就能看见 key，别人能把你仓库清空。所以 token 只放在后端的环境变量里。

**上传接口需要你部署一次**（免费，5 分钟）。没部署之前网站能正常打开、能浏览下载，只是传不了东西，页面上会有提示条。

## 一、页面先上线

1. 打开 <https://github.com/thy2014/RoastWholeLamb-ResourceWebsite/settings/pages>
2. **Source** 选 `Deploy from a branch`
3. **Branch** 选 `main`，目录选 `/ (root)`，保存
4. 等 1-2 分钟。`CNAME` 已写好，Custom domain 应是 `xn--15q708eq7j.xn--0iv.gay`；HTTPS 证书自动签，刚推完可能要等十几分钟。

## 二、部署后端（二选一）

### 方案 A：Cloudflare Worker（推荐，能传大文件）

1. <https://dash.cloudflare.com> → **Workers & Pages** → **Create** → **Worker**
2. 起名例如 `roast-lamb-api`，创建后点 **Edit code**
3. 把仓库里 **`shared/core.js` 整个文件**全选粘进去（它本身就是完整的 Worker，没依赖），点 **Deploy**
4. 到 Worker → **Settings** → **Variables and Secrets**，加：

   | 名称 | 值 | 类型 |
   |---|---|---|
   | `GH_TOKEN` | 下面第三节生成的 token | Secret |
   | `GH_REPO` | `thy2014/RoastWholeLamb-ResourceWebsite` | Text |
   | `GH_BRANCH` | `main` | Text |
   | `AUTH_SECRET` | 一串 32 位以上随机字符 | Secret |
   | `ALLOWED_ORIGIN` | `https://xn--15q708eq7j.xn--0iv.gay` | Text |
   | `MAX_FILE_MB` | `20`（可选） | Text |
   | `ADMIN_USERS` | 你的用户名（可选，能删别人的资源） | Text |

5. 打开 `你的地址/api/health`，返回 `{"ok":true,...}` 才算成功

### 方案 B：Vercel

1. 用 GitHub 登录 <https://vercel.com> → **Add New** → **Project** → 选这个仓库 → Import
2. 根目录留空（`api/` 就在仓库根上），环境变量照上表填
3. Deploy，地址形如 `https://xxx.vercel.app`

> Vercel 免费版单次请求 4.5 MB 上限，大文件用 Cloudflare。

### 最后一步

打开 `config.js`，把 `apiBase` 改成后端地址（末尾不带斜杠）：

```js
apiBase: "https://roast-lamb-api.xxx.workers.dev",
```

等 Pages 重新构建（约 1 分钟），刷新页面即可。

## 三、生成 GitHub token

1. <https://github.com/settings/personal-access-tokens/new>
2. 名字随便，有效期建议 1 年
3. **Repository access** → `Only select repositories`，只勾这个仓库
4. **Permissions** → **Repository permissions** → **Contents** 设为 `Read and write`
5. 生成后复制 `github_pat_...`，粘到后端 `GH_TOKEN`

这个 token 只对这一个仓库有读写权限，泄露了也动不了其他仓库。

## 四、用起来

- 右上角「上传资源」→ 没登录会弹登录框，切到注册，用户名 + 密码（≥4 位）直接注册
- 拖文件进框或点选，支持多选，一个一个传，有进度条
- 传完立刻出在列表里，别人换台电脑打开同一个域名就能下
- 自己传的卡片右上角有 `×`，鼠标移上去才显示

限制：单文件 20 MB（GitHub 单文件硬上限 100 MB）；仓库总量建议别超 1 GB。

## 五、目录

```
├─ index.html          页面
├─ styles.css          样式
├─ app.js              前端逻辑（原生 JS，无构建步骤）
├─ config.js           站点配置：后端地址、大小上限
├─ data/
│  ├─ index.json       资源清单，上传时后端自动写
│  └─ accounts.json    账号表，只存 salt + PBKDF2 哈希
├─ files/              文件本体，上传时后端自动写
├─ shared/core.js      后端全部逻辑，也是可直接粘到 Cloudflare 的 Worker
├─ api/[...path].js    Vercel 入口
└─ CNAME               自定义域名
```

接口：`GET /api/health`、`GET /api/list`、`POST /api/register`、`POST /api/login`、`POST /api/upload`、`GET /api/download/:id`、`DELETE /api/file/:id`。

## 六、出问题先看这几条

| 现象 | 原因 |
|---|---|
| 「上传未接入后端」 | `config.js` 的 `apiBase` 没填或打不开，先试 `地址/api/health` |
| `/api/health` 返回 `{"ok":false}` | 后端变量缺 `GH_TOKEN` 或 `GH_REPO` |
| 上传报 GitHub 401 | token 权限不够，要 `Contents: Read and write` 且包含本仓库 |
| 上传报 413 | 文件超过 `MAX_FILE_MB`，或 Vercel 的 4.5 MB 限制 |
| 上传报 409 | 两人同时写同一个 json，代码会自动重试，再点一次即可 |
| 下载 404 | 静态文件还没发布，等一分钟或走后端下载地址 |
| 域名打不开 / 证书不对 | Pages 的 Custom domain 是否是这个域名；DNS 的 CNAME 指向 `thy2014.github.io` |

> `data/accounts.json` 是公开文件，只有加盐哈希，没有明文密码。但密码太简单（比如 `1234`）理论上能被跑出来，别用你其他站点的同款密码。
