# 《麺と私 · 吃面手账》Cloudflare 一体化部署指南

本项目采用 **Cloudflare Workers（静态 PWA 托管 + Hono API）+ D1（SQLite 数据库）+ R2（照片存储）** 一体化架构：
- 前端与后端跑在**同一个 HTTPS 域名**下（无需处理 CORS，天然支持 iOS Safari「添加到主屏幕」PWA）；
- 平时断网也能离线记面，联网后自动双向同步，换 iPhone 登录同一账号即可一键恢复全部记录与照片。

---

## 一、本地联调（零 Cloudflare 账号即可跑完整套）

```bash
cd men-note

# 1. 应用本地 D1 数据库表结构
pnpm db:migrate:local

# 2. 启动本地 Cloudflare Worker（自动本地模拟 D1 + R2，端口 8787）
pnpm dev:worker

# 3. 另开一个终端启动前端（/api 自动代理到 8787，端口 5178）
pnpm dev
```

---

## 二、一键上线到 Cloudflare（约 3 分钟）

### 1. 登录 Cloudflare
```bash
npx wrangler login
```

### 2. 创建线上 D1 数据库
```bash
npx wrangler d1 create men-note-db
```
把终端输出的 `database_id` 填进 `wrangler.toml` 中的 `database_id = "..."`。

执行远程建表迁移：
```bash
pnpm db:migrate:remote
```

### 3. 创建 R2 照片桶（可选，免费额度 10GB/月）
```bash
npx wrangler r2 bucket create men-note-photos
```
> **零绑卡提示**：如果账号暂未开通 R2，只需把 `wrangler.toml` 里 `[[r2_buckets]]` 那三行注释掉，后端会自动无缝切换为把压缩后的照片（每张 ~150KB）存入 D1 `media_blobs` 表，前端和 API 完全不用改代码！

### 4. 配置定位、地图、口碑与 AI 选面密钥
```bash
npx wrangler secret put TENCENT_LBS_KEY        # 腾讯位置服务 Key（定位/搜店/路线主通道）
npx wrangler secret put AMAP_WEB_KEY           # 可选：高德 Web服务 Key（评分/人均/天气/实拍图/路线兜底）
npx wrangler secret put AMAP_JS_KEY            # 可选：高德 Web端 JS Key（开启站内交互地图）
npx wrangler secret put AMAP_JS_SECURITY_CODE  # 可选：高德 Web端安全密钥（经 /_AMapService 代理，不暴露前端）
npx wrangler secret put AI_BASE_URL            # 可选：OpenAI 兼容接口地址（如 DeepSeek）
npx wrangler secret put AI_API_KEY             # 可选：大模型 API Key
npx wrangler secret put AI_MODEL               # 可选：模型名称（未配置主模型时自动降级为 Cloudflare Workers AI）
```
> 密钥均以 Cloudflare Worker Secret 方式加密存储，**切勿写入 `wrangler.toml` 或提交到 Git 仓库**。本地联调时可写入已 gitignore 的 `.dev.vars` 文件；`wrangler.toml` 已绑定 `[ai]`，即使不配外部模型密钥也能自动使用 Cloudflare Workers AI 免费每日额度兜底。

### 5. 构建并一键发布前后端
```bash
pnpm run deploy
```
发布成功后，终端会给出一个类似 `https://men-note.<你的子域>.workers.dev` 的 HTTPS 网址（也可以在 Cloudflare 控制台绑定自定义域名）。

---

## 三、给女生装到 iPhone 桌面
1. 用 **iPhone Safari** 打开部署好的 HTTPS 链接；
2. 点击底部 **分享图标** → **添加到主屏幕**；
3. 点右上角 **云同步** 注册/登录一个极简用户名与密码，之后换手机登录同一账号就能找回全部手账和照片！
