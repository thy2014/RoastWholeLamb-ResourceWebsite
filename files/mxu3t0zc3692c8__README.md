# 霜线零区 · 原作单文件版

## 怎么玩

双击 `霜线零区.html`，浏览器打开后点「开始游戏」即可。首次进入需要 40–60 秒加载（解压引擎和素材），之后是游戏内的标题页。

- 推荐用 **Chrome / Edge** 打开
- 全程离线，不需要联网，不需要 B 站账号
- 存档存在浏览器本地（localStorage），换浏览器 / 清缓存会丢档

`启动.bat` 是给 Windows 用的备用入口（等价于双击 html）。它内部用 `*.html` 通配符去找同目录的 html，不写死中文文件名，避免编码问题。

## 这个文件是什么

官方原版「霜线零区」的完整运行时，全部资源压进了一个 HTML：

| 内容 | 原文件 | 大小 |
|---|---|---|
| 引擎运行时 | ToyRuntime.js + ToyRuntime.wasm | 2.5 MB wasm |
| 平台层 | toy-platform.js + toy-host.js + inflate.js | — |
| 游戏脚本 | code pack（486 个 Lua / XML / shader） | 1.86 MB |
| 游戏素材 | assets pack（116 个文件：字体、贴图、音效） | 3.46 MB |
| 清单 | manifest.json | 15 KB |

以上全部 base64 内嵌在 HTML 里（约 10.9 MB），运行时由一段 `fetch` 拦截代码从内存解码喂给引擎，所以 `file://` 直接打开也能跑。

## 相对原版改了什么

只动了五处，玩法/数值/内容完全一致：

1. 删掉了页面顶部「如果在 iframe 外就跳去 bilibili.com」的强制跳转
2. 把 B 站 SDK 换成本地 stub（账号校验恒过，返回一个本地玩家 id）——原版必须登录 B 站才能开始游戏
3. 几句界面文案（"游戏进度随 B 站账号同步" → "离线单机版 · 存档保存在本机" 等）
4. 把联机服务器地址指向本机空端口（`wss://127.0.0.1:1/mp/ws`）：联机模块照常初始化，但永远连不上服务器
5. 页面一打开就把 localStorage 里残留的封禁缓存（`frostline_mp_ban_lock_v2.json`）清掉

> 第 4、5 条是必须的。本地 stub 的玩家 id 是假的，一旦去连官方联机服务器（wss://toy.godotad.com/mp/ws），服务器会把这个 id 判成异常账号，下发「永久封禁」，游戏就弹出「账号已被封禁，无法进入游戏」。
> 而且这个封禁会被游戏写进浏览器本地存储，**重开也不会消失**（游戏设计就是"重开也生效"）。所以只改服务器地址还不够，还得把已经写进去的那条记录删掉 —— 第 5 条干的就是这个。清掉之后，联机也连不上服务器了，不会再被写新的。

## 已验证

- Chrome 121（headless + Xvfb + swiftshader WebGL2）下 `file://` 直开
- 加载 → 标题页 → 点击「开始游戏」→ 新兵训练场，画面/UI/音效池初始化正常
- 日志：`[ToyRuntime] Urho3D + Lua 5.4 + NanoVG + Yoga initialized`、`[霜线零区] 启动完成 场景=title 卢布=1000`、`[Sfx] native PCM WAV pool ready: voices=20 preloaded=110/110`

## 来源

原站：https://www.bilibilitoy.com/toy/frostline-zero/61948347551744-v116643/index.html
