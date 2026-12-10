# 《麺と私 · 吃面手账》国内手机免代理直连部署指南（Sealos / Docker / 腾讯云）

本指南适用于将前后端 + SQLite 数据库 + 照片文件存储打包进**单个 Docker 容器**，部署到国内直连云平台，确保 iPhone 4G/5G 无需代理直接秒开并可「添加到主屏幕」。

---

## 方式一：Sealos 国内区（最省心，自带国内直连 HTTPS 域名）

1. 打开 [Sealos 国内公有云](https://cloud.sealos.cn)（推荐选**北京**或**广州**区，新用户送体验额度，个人吃面手账挂 1GB 磁盘每天仅需几分钱）。
2. 进入桌面打开 **应用管理（App Launchpad）** → 点击 **新建应用**：
   - **应用名称**：`men-note`
   - **镜像名**：填你推送到 GHCR / Docker Hub / 阿里云镜像仓库的镜像（或用 Sealos 的 DevBox/Git 部署）
   - **CPU / 内存**：选最小规格 `0.2 Core` + `256 MB`（足够几十人同时顺滑使用）
   - **容器暴露端口**：`3000`，打开 **外网访问（自动分配国内直连 HTTPS 二级域名）**
   - **本地存储（持久卷）**：点击添加存储，挂载路径填 **`/data`**，容量 `1 Gi`（用于永久保存 SQLite 数据库与全部吃面照片，重启升级不丢数据！）
3. 点击 **部署应用**，等待约 30 秒显示 `Running` 后，直接用 iPhone Safari 打开系统分配的 `https://xxxx.sealosbja.site`（或对应区域名）→ 分享 → **添加到主屏幕**！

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
