# 《麺と私 · 吃面手账》国内手机免代理直连部署指南（Sealos / Docker / 腾讯云）

本指南适用于将前后端 + SQLite 数据库 + 照片文件存储打包进**单个 Docker 容器**，部署到国内直连云平台，确保 iPhone 4G/5G 无需代理直接秒开并可「添加到主屏幕」。

---

## 方式一：Sealos 国内区（最省心，自带国内直连 HTTPS 域名）

1. 打开 [Sealos 杭州区](https://hzh.sealos.run)（或北京 `bja.sealos.run` / 广州 `gzg.sealos.run`，微信登录新用户送体验额度，个人吃面手账挂 1GB 磁盘每天约 ¥0.23）。
2. 进入桌面打开 **应用管理（App Launchpad）** → 点击 **新建应用**：
   - **应用名称**：`men-note`
   - **镜像名**：`ghcr.nju.edu.cn/wjyzhixing/men-note:latest`（通过南大国内镜像源加速拉取 GHCR 镜像）
   - **CPU / 内存**：选 `0.2 Core` + `256 M`（足够几十人同时顺滑使用）
   - **容器暴露端口**：`3000`，打开 **公网访问（自动分配阿里云国内直连 HTTPS 二级域名）**
   - **本地存储（持久卷）**：点击新增，挂载路径填 **`/data`**，容量 `1 Gi`（用于永久保存 SQLite 数据库与全部吃面照片，重启升级不丢数据！）
   - **环境变量（可选，按需开启附近找面、交互地图、高德口碑与 AI 选面）**：
     - `TENCENT_LBS_KEY`（腾讯位置服务 Key：定位/搜店/路线规划主通道）
     - `AMAP_WEB_KEY`（高德 Web 服务 Key：评分/人均/实时天气/实拍图/路线兜底）
     - `AMAP_JS_KEY` 与 `AMAP_JS_SECURITY_CODE`（高德 Web 端 JS Key + 安全密钥：开启站内暖色交互地图）
     - `AI_BASE_URL`、`AI_API_KEY`、`AI_MODEL`（开启 DeepSeek AI 选面小助手）
3. 点击 **部署应用**，等待约 20 秒显示 `Running` 后，直接用 iPhone Safari 打开系统分配的 `https://xxxx.sealoshzh.site` → 分享 → **添加到主屏幕**！

---

## 方式二：任意国内/香港云服务器（Docker Compose 一行启动）

```bash
cd men-note
docker compose up -d --build
```
访问 `http://<你的服务器IP>:3000`（所有数据持久化保存在当前目录 `./data/` 下，包含 `men-note.db` 和 `uploads/`）。

---

## 方式三：本地直接用 Node 22 运行（无需 Docker）

```bash
cd men-note
pnpm build && pnpm build:server
PORT=3000 DATA_DIR=./data pnpm start:node
```
