<div align="center">

<img src="public/favicon.svg" width="96" height="96" alt="麺と私 · 吃面手账 Logo" />

# 麺と私 · 吃面手账（MenNote）

**把热气腾腾的每一碗，写进生活里。**

灵感来自电影《花束般的恋爱》中八谷绢的个人拉面博客《麺と女子大生》——<br/>
一款温柔可爱的日系手账风 iOS PWA 个人面食打分与探店记录本，支持离线记面、Canvas 高清打卡海报与跨手机云端双向同步。

<p>
  <img src="https://img.shields.io/badge/React-19-E47D55?style=flat-square&logo=react&logoColor=white" alt="React 19" />
  <img src="https://img.shields.io/badge/TypeScript-5.x-3B2F2A?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/iOS-PWA%20Offline%20First-7F9E82?style=flat-square&logo=apple&logoColor=white" alt="iOS PWA" />
  <img src="https://img.shields.io/badge/Backend-Hono%20%2B%20SQLite-D98892?style=flat-square&logo=sqlite&logoColor=white" alt="Hono + SQLite" />
  <img src="https://img.shields.io/badge/Deploy-Sealos%20%7C%20Docker%20%7C%20Cloudflare-E2AC44?style=flat-square" alt="Deploy Targets" />
</p>

<p>
  <a href="https://vstanvxhhpvq.sealoshzh.site"><strong>🍜 线上体验（国内直连）</strong></a>
  &nbsp;·&nbsp;
  <a href="docs/PRD.md">📄 产品文档 (PRD)</a>
  &nbsp;·&nbsp;
  <a href="docs/AI_RECOMMEND_DESIGN.md">✨ AI 选面设计文档 (v3.0)</a>
  &nbsp;·&nbsp;
  <a href="DEPLOY_CHINA.md">🇨🇳 国内直连部署</a>
  &nbsp;·&nbsp;
  <a href="DEPLOY_CLOUDFLARE.md">☁️ Cloudflare 部署</a>
  &nbsp;·&nbsp;
  <a href="docs/DB_OPS.md">🛠️ 数据库运维手册</a>
</p>

</div>

---

## 📸 界面一览（iPhone 390×844 实机视口）

<table>
  <tr>
    <td align="center" width="33%">
      <img src="docs/screenshots/01-home.png" alt="日系暖纸手账首页" width="240" /><br/>
      <sub><b>面账首页</b> · 暖纸纹理 / 和纸胶带 / 胶片滤镜</sub>
    </td>
    <td align="center" width="33%">
      <img src="docs/screenshots/02-detail.png" alt="博客风详情与雷达图" width="240" /><br/>
      <sub><b>手账详情</b> · 0.5 步进面碗评分与四维风味图谱</sub>
    </td>
    <td align="center" width="33%">
      <img src="docs/screenshots/03-poster-journal.png" alt="花束手账风海报" width="240" /><br/>
      <sub><b>打卡海报 · 花束手账风</b>（3:4 小红书比例）</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="33%">
      <img src="docs/screenshots/04-poster-receipt.png" alt="日式面馆小票风海报" width="240" /><br/>
      <sub><b>打卡海报 · 日式面馆小票风</b>（锯齿边 + 矢量半星）</sub>
    </td>
    <td align="center" width="33%">
      <img src="docs/screenshots/05-pavilion-stats.png" alt="小馆报告与勋章墙" width="240" /><br/>
      <sub><b>我的面食小馆</b> · 口味 DNA 分布与成就印章墙</sub>
    </td>
    <td align="center" width="33%">
      <img src="docs/screenshots/06-cloud-sync.png" alt="离线优先云端同步" width="240" /><br/>
      <sub><b>云端双向同步</b> · 断网秒记，换手机登录一键找回</sub>
    </td>
  </tr>
</table>

---

## ✨ 核心特性

| 模块 | 亮点细节 |
| :--- | :--- |
| **AI 选面小助手（v3.0 · Workflow + Tools）** | 说出当下心情、预算、人数或忌口，4 阶段确定性工作流实时 SSE 推送进度：先给温柔共情与面食建议，再并发调用 **手账口味 DNA（防重复 + 自动剔除避雷黑名单 + 关联想吃清单）+ 腾讯搜店 + 高德评分/营业状态 + 面友口碑**，零幻觉精选 3~5 家附近真店卡片（DeepSeek 主模型 + Cloudflare Workers AI + 规则引擎三重兜底） |
| **附近面馆雷达（v2.1 · 腾讯 + 高德双源融合）** | 接入腾讯位置服务（GPS 定位与 WGS-84→GCJ-02 本地零配额纠偏 / IP 兜底 / 商圈切换）并并行融合高德 Web 服务，直接展示 **高德评分、人均消费、营业时间与门店实拍图**；支持 **一键复制店名 / 地址 / 复制约饭** 与地图导航 |
| **多平台口碑与全网评价直达（v2.1）** | 门店详情页并排对照 **高德地图口碑** 与 **麺と私匿名面友评分**（含回头率、四维均分与高频标签），并提供一键直达 **大众点评 / 小红书 / 美团 / 高德** 查看全网真实文字评价与晒图 |
| **日系文艺手账体验** | 暖白纸感背景（`#FAF6F0`）+ 溏心蛋暖橘（`#E47D55`）配色、定制手绘 SVG 图标、和纸胶带、暖胶片轻滤镜、**手账流 / 拍立得墙**双视图切换 |
| **泛面食动态打分体系** | 覆盖日式拉面、中式汤面、拌面炒面、意面、乌冬、米线粉类、深夜泡面等 8 大品类；支持 **0.5 分步进手绘面碗打分**，四维小项随品类智能切换（汤面 `汤底灵魂` ↔ 干拌 `酱汁挂味`） |
| **《花束》风温柔彩蛋** | 8 枚带盖章动效的橡皮印章（`一人食友好`、`下雨天必吃`、`深夜救赎` 等），保存记录后弹出「走出店门前记得摘下纸围裙哦」等轻提示 |
| **纯本地 Canvas 海报工坊** | 内置 **花束手账（3:4）**、**日式面馆小票**、**极简拍立得（9:16）** 三套 2x 高清模板，纯原生 Canvas 绘制，iOS 支持原生系统分享面板存相册或长按保存 |
| **我的面食小馆** | **想吃清单（Wish List）** 支持一键「我吃到了！去打分 →」转正式记录；自带私藏封神红榜、避雷小黑本、8 枚成就印章与 JSON 一键备份 |
| **iOS PWA + 离线优先同步** | 零外部字体阻塞（iOS 原生高清日系字体栈）、适配安全区与桌面图标；数据先落本地 IndexedDB，联网自动与云端双向 LWW 合并 |

---

## 🔄 产品核心使用流程

```mermaid
flowchart LR
    A["🍜 吃完一碗面"] --> B["点击底部「记一碗」"]
    B --> C["拍图自动压缩 + 选品类<br/>(支持一键切「在家自煮」)"]
    C --> D["0.5 步进面碗打分<br/>+ 动态四维小项 + 盖橡皮章"]
    D --> E["秒存本地 IndexedDB<br/>弹出纸围裙温柔彩蛋"]
    E --> F["🎨 打卡海报工坊<br/>手账 / 小票 / 拍立得 3 套模板"]
    E --> G["☁️ 联网自动双向云同步<br/>照片与记录安全上云"]

    W["📌 刷到种草面馆"] --> W1["存进小馆「想吃清单」"]
    W1 -->|"拔草一键带入"| B
```

---

## 🏗️ 离线优先 + 双云同构架构

同一套前端 PWA（IndexedDB + Workbox）与同构 Hono REST API，同时支持 **国内直连单容器（Node 22 SQLite + Docker / Sealos）** 和 **边缘 Serverless（Cloudflare Workers + D1 + R2）** 两种部署方式：

```mermaid
flowchart TD
    subgraph Client["📱 iPhone Safari / PWA（离线优先）"]
        UI["React 19 + TypeScript + Tailwind CSS"]
        IDB["IndexedDB (Dexie.js v2)<br/>记录 · 想吃清单 · 软删除墓碑 · 草稿"]
        SW["Workbox Service Worker<br/>离线 App Shell + /api/uploads/* 图片缓存"]
        Canvas["Canvas 2D 海报引擎<br/>花束手账 / 面馆小票 / 拍立得"]
        Sync["离线优先双向同步引擎<br/>LWW 合并 + 客户端 1200px 图片压缩"]
    end

    UI --> IDB
    UI --> Canvas
    UI --> Sync
    SW -.缓存静态资源与照片.-> UI

    subgraph ServerA["🇨🇳 方案 A：国内直连单容器（Sealos / Docker）"]
        NodeAPI["Node 22 + Hono API<br/>静态托管 ./dist + /api/*"]
        SQLite["/data/men-note.db<br/>Node 原生 node:sqlite (WAL)"]
        DiskImg["/data/uploads/*<br/>持久卷图片托管"]
        NodeAPI --> SQLite
        NodeAPI --> DiskImg
    end

    subgraph ServerB["☁️ 方案 B：Cloudflare 全家桶（主开发）"]
        CFWorker["Cloudflare Workers + Hono<br/>Workers Assets + /api/* + 腾讯 LBS 代理"]
        D1["Cloudflare D1 (SQLite)"]
        R2["Cloudflare R2（未开通自动降级 D1）"]
        CFWorker --> D1
        CFWorker --> R2
    end

    Sync <-->|"HTTPS 同源 /api/sync & /api/uploads"| NodeAPI
    Sync <-->|"HTTPS 同源 /api/sync & /api/uploads"| CFWorker
```

---

## 🔁 换手机一键找回同步时序

```mermaid
sequenceDiagram
    autonumber
    participant PhoneA as 📱 旧手机（iPhone A）
    participant Cloud as ☁️ 云端后端（SQLite + 照片存储）
    participant PhoneB as 📱 新手机（iPhone B）

    Note over PhoneA: 地铁断网 / 未登录也可正常记面
    PhoneA->>PhoneA: 压缩照片 (~150KB) 并写入本地 IndexedDB
    PhoneA->>Cloud: 注册 / 登录账号（PBKDF2-SHA256 鉴权）
    PhoneA->>Cloud: POST /api/uploads 上传本地图片 → 返回 /api/uploads/:id
    PhoneA->>Cloud: POST /api/sync 双向 LWW 合并本地手账与想吃清单
    Cloud-->>PhoneA: 返回 serverTime，标记已同步

    Note over PhoneB: 换新手机打开网址并添加到主屏幕
    PhoneB->>Cloud: 登录同一用户名与密码
    PhoneB->>Cloud: POST /api/sync (since = 0) 拉取全量云端手账
    Cloud-->>PhoneB: 下发全部面账、想吃清单与照片 URL
    PhoneB->>Cloud: GET /api/uploads/:id 加载并由 PWA 缓存照片
    Note over PhoneB: ✨ 所有吃面手账与照片完整恢复
```

---

## 📂 项目目录结构

```text
men-note/
├── src/                        # 前端 React 19 + TypeScript PWA
│   ├── components/             # 互动面碗打分、四维雷达图、手账卡片、门店详情抽屉、海报工坊、云端账号弹窗
│   │   └── icons/NoodleIcons.tsx   # 全套定制手绘 SVG 图标与橡皮印章
│   ├── pages/                  # JournalHome（面账首页）、NearbyPage（附近面馆雷达）、PavilionPage（清单/我的小馆）
│   ├── db/                     # Dexie IndexedDB v3 封装与《花束》风示例手账
│   ├── services/               # 云端 API 客户端（同步 + 腾讯 LBS 附近搜店）与离线优先双向 LWW 同步引擎
│   └── utils/                  # 图片压缩、定位/复制/地图导航工具、纯 Canvas 三套海报渲染器、统计勋章、JSON 备份
├── server/                     # Node 22 原生 SQLite 单容器后端（Sealos / Docker / VPS）
├── worker/                     # Cloudflare Workers + D1 + R2 后端及迁移脚本
├── public/                     # PWA 图标（180/192/512 PNG & SVG）
├── docs/                       # PRD、数据库运维手册与界面截图
├── Dockerfile                  # 多阶段精简 node:22-alpine 镜像（零原生 C++ 编译依赖）
├── docker-compose.yml          # 自有服务器一键启动配置
└── .github/workflows/docker.yml # 自动构建 linux/amd64 镜像推送至 GHCR
```

---

## 🚀 本地开发与部署

### 1. 本地快速运行（Node 22 + pnpm）

```bash
pnpm install

# 方式 A：前后端一体本地启动（Node 22 原生 SQLite，自动建库在 ./data）
pnpm build && pnpm build:server
PORT=3000 DATA_DIR=./data pnpm start:node

# 方式 B：前端热更新 + Cloudflare 本地 D1/R2 模拟
pnpm db:migrate:local
pnpm dev:worker   # 终端 1（端口 8787）
pnpm dev          # 终端 2（端口 5178，/api 自动代理到 8787）
```

### 2. Docker 一键运行

```bash
docker compose up -d --build
# 访问 http://localhost:3000，数据库与照片持久化在 ./data
```

### 3. 云端部署与运维文档
- **国内手机免代理直连（推荐）**：见 [DEPLOY_CHINA.md](DEPLOY_CHINA.md)（Sealos 杭州/北京区 + 1GB `/data` 持久卷，国内 5G 实测 <100ms 秒开）
- **Cloudflare 边缘部署**：见 [DEPLOY_CLOUDFLARE.md](DEPLOY_CLOUDFLARE.md)（Workers + D1 + R2 一体化部署）
- **数据库查询、重置密码与备份迁移**：见 [docs/DB_OPS.md](docs/DB_OPS.md)
- **完整产品需求文档**：见 [docs/PRD.md](docs/PRD.md)
- **v3.0 AI 选面推荐设计文档（Workflow + Tools）**：见 [docs/AI_RECOMMEND_DESIGN.md](docs/AI_RECOMMEND_DESIGN.md)

---

<div align="center">
  <sub>🍜 吃完这碗面，走出店门前记得摘下纸围裙哦。</sub>
</div>
