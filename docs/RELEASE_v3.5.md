# 《麺と私 · 吃面手账》v3.5.0 发布与部署操作手册（Runbook）

> **适用版本**：`v3.5.0`（分支 `release/v3.5` → 合并至 `main`）  
> **核心内容**：F1 我的吃面足迹与手绘示意海报 · F2 保留收藏理由的智能想吃清单与打卡关联 · F3 老店复吃档案与私人点单提醒  
> **数据库变更**：纯增量无破坏迁移 `worker/migrations/0004_v35_footprint_wish_archive.sql`（仅 `ALTER TABLE ADD COLUMN` + 存量 `visited=1` 状态回填，**不删除/修改任何已有字段与数据**）  
> **客户端升级**：Dexie IndexedDB `v4 → v5`（新增 `shopPrefs` 表，保留全部原有主键，存量账号与手账无损平滑升级）

---

## 一、发版前检查清单（Pre-Flight）

在正式切换生产前，先在本地确认代码、测试与密钥状态全部干净：

```bash
cd men-note

# 1. 确认当前处于 release/v3.5（或即将合入的 v3.5.0 Tag）
git fetch origin --tags
git checkout release/v3.5
git log -1 --oneline --decorate

# 2. 运行全量类型检查、24 项自动化测试、前端与 Node 服务端构建
pnpm typecheck && pnpm test && pnpm build && pnpm build:server

# 3. 演练本地 D1 迁移（确保 0004 幂等无语法报错）
pnpm db:migrate:local
```

预期全部通过：
- `tsc --noEmit`（前端 / Worker / Node 三端 0 报错）
- `vitest run`：**24 passed (24)**（涵盖 PRD §10.2 固定样例、AC15–AC17、Dexie v5 原子事务与 Node Sync v2 隐私隔离）
- `vite build` & `tsc -p server/tsconfig.json` 成功

---

## 二、生产数据先行备份（必做）

### 1. Cloudflare 远程 D1 备份与行数留底

```bash
# 1. 一键导出远程生产库到 ./backups/（自动保留近 30 份）
pnpm run backup:d1

# 2. 记录发版前生产表行数（用于发版后逐项比对，确保零数据丢失）
npx wrangler d1 execute men-note-db --remote --command \
  "SELECT (SELECT COUNT(*) FROM users) AS users,
          (SELECT COUNT(*) FROM entries) AS entries,
          (SELECT COUNT(*) FROM wishes) AS wishes,
          (SELECT COUNT(*) FROM media_blobs) AS photos,
          (SELECT COUNT(*) FROM public_contributions) AS contribs;"
```

### 2. Sealos 国内节点（如有在线数据）

按 [docs/DB_OPS.md](./DB_OPS.md) 从 `/data/men-note.db` 导出快照留底后再重启升级。

---

## 三、合并分支至 `main`（同步触发 GHCR 镜像构建）

确认备份完成后，以 fast-forward 方式将 `release/v3.5` 合入 `main`：

```bash
git checkout main
git pull --ff-only origin main
git merge --ff-only release/v3.5
git push origin main
```

> **说明**：推送 `main` 会自动触发 `.github/workflows/docker.yml`，构建并推送最新的 `ghcr.io/wjyzhixing/men-note:latest` 镜像（供 Sealos 国内节点拉取）。

---

## 四、Cloudflare Workers + D1 主站部署

主站域名：`https://noodle.whmjack.cc.cd`（及 `https://men-note.wjy19971220.workers.dev`）

> **推荐：直接使用一键安全升级脚本**（已串联「本地质检 → 远程 D1 行数留底与导出备份 → 增量迁移 → Worker 发布 → 线上 `/api/health` 与私密图 401 抽检」全步骤）：
> ```bash
> # 1. 先做只读预演（不改线上库、不部署）
> pnpm run upgrade:cf -- --dry-run
>
> # 2. 确认无误后执行正式升级（会交互确认一次）
> pnpm run upgrade:cf
> ```
> 若需逐步手工执行，可按下方 1~5 分步操作：

### 1. 执行远程 D1 增量迁移（`0004_v35_footprint_wish_archive.sql`）

```bash
# 查看待执行迁移清单（应仅列出 0004_v35_footprint_wish_archive.sql）
npx wrangler d1 migrations list men-note-db --remote

# 应用增量迁移（零停机、不破坏已有记录）
pnpm db:migrate:remote
```

### 2. 核验远程 D1 表结构与存量行数

```bash
# 确认新列已生效且生产行数与发版前完全一致
npx wrangler d1 execute men-note-db --remote --command \
  "SELECT (SELECT COUNT(*) FROM users) AS users,
          (SELECT COUNT(*) FROM entries) AS entries,
          (SELECT COUNT(*) FROM wishes) AS wishes,
          (SELECT COUNT(*) FROM media_blobs) AS photos,
          (SELECT COUNT(*) FROM public_contributions) AS contribs;"

npx wrangler d1 execute men-note-db --remote --command \
  "PRAGMA table_info(entries);" | grep -E "shop_city|eaten_time|portion_size|next_order_reminder|reminder_scope|custom_shop_key"

npx wrangler d1 execute men-note-db --remote --command \
  "PRAGMA table_info(wishes);" | grep -E "city|recommend_reason|ref_cost|ref_open_time|completion_type|link_status|actual_noodle_name"
```

### 3. 核对 Worker Secrets（沿用 v3.4，无需新增密钥）

v3.5 **未新增外部 API 密钥**，现有 Cloudflare Worker Secrets 保持不变即可：
- 必配：`TENCENT_LBS_KEY`
- 推荐：`AMAP_WEB_KEY`、`AMAP_JS_KEY`、`AMAP_JS_SECURITY_CODE`、`AI_BASE_URL`、`AI_API_KEY`、`AI_MODEL`
- 地区门控：**海外 Cloudflare 节点保持不设置 `BAIDU_ENABLED=1`**（默认静默关闭且隐藏百度评分卡片）

如需核对已配置的 Secret 名称列表（不会明文输出值）：

```bash
npx wrangler secret list
```

### 4. 构建前端 PWA 并发布至 Cloudflare Workers

```bash
pnpm run deploy
```

### 5. 线上健康检查与私密安全抽检

```bash
# 1. 验证协议版本与 v3.5 能力开关
curl -sS https://noodle.whmjack.cc.cd/api/health
```

预期返回包含：
- `"ok": true`
- `"protocolVersion": "3.5"`
- `"capabilities": { "syncV2": true, "contributions": true, "trash": true, "strictAi": true, "footprints": true, "smartWish": true, "shopArchive": true }`
- `"baiduEnabled": false`

```bash
# 2. 验证私密照片未携带 Token 仍严格返回 401（确保 R1 私密边界无回退）
curl -i -sS https://noodle.whmjack.cc.cd/api/uploads/nonexistent-private-check.jpg | head -n 5
```

---

## 五、Sealos 国内直连节点升级（Node 22 + SQLite）

国内节点：`https://vstanvxhhpvq.sealoshzh.site`

1. 打开 GitHub Actions 确认 **`Build and Push Docker Image`** 工作流已针对本次 `main` 提交运行成功（绿勾）。
2. 登录 [Sealos 杭州区](https://hzh.sealos.run) → **应用管理（App Launchpad）** → 进入 `men-note` 应用：
   - 核对镜像地址为 `ghcr.nju.edu.cn/wjyzhixing/men-note:latest`（或 `ghcr.io/wjyzhixing/men-note:latest`）；
   - 核对持久化存储挂载路径 **`/data`（1Gi）** 保持不变；
   - 核对环境变量（国内节点如需开启百度三源口碑，可同时配置 `BAIDU_ENABLED=1` 与 `BAIDU_LBS_AK`；否则留空即可）。
3. 点击右上角 **变更 / 重启** 拉取新镜像。
   - **数据库迁移说明**：Node 服务端启动时会自动通过 `initV34SchemaNode` (`ensureColumn`) 幂等补齐全部 v3.5 新字段，**无需手工登录容器执行 SQL**。
4. 容器变为 `Running` 后验证健康接口：

```bash
curl -sS https://vstanvxhhpvq.sealoshzh.site/api/health
```

确认 `"service": "men-note-node"`、`"protocolVersion": "3.5"` 且 `"footprints": true`、`"smartWish": true`、`"shopArchive": true`。

---

## 六、上线后真机冒烟验收清单（iPhone Safari / PWA）

发版后在 iPhone Safari / 主屏 PWA 刷新 1 次等待 Service Worker 更新，快速走查以下 6 项：

- [ ] **存量无损**：已登录账号刷新后历史手账、照片、想吃清单数量完整无缺失，同步胶囊显示 `已同步`。
- [ ] **F1 我的足迹**：进入「附近」→ 顶栏切至 **「我的足迹」**，测试城市/月份/6 态筛选、地图/列表切换、「待补位置」补全撤销及 **「做足迹海报」**（确认标注「位置示意」且无门牌、无备注、无避雷店）。
- [ ] **F2 智能想吃清单**：从 AI 选面或附近门店点「想吃」，确认带入 `推荐理由` 且与 `我的备注` 分栏；返回「附近」确认附近有想吃分店时显示快捷横条；打卡保存前弹出「这次吃到了哪一碗」，并在「已拔草」测试「撤销关联」不删手账。
- [ ] **F3 老店复吃档案**：从详情页点击店名或「清单 → 私藏红黑榜 → 常去面馆」进入 **「我在这家吃过」**，核对到店日数、面单别名合并撤销及「照上次点」预填范围。
- [ ] **私人点单提醒隔离**：填写「下次记得」保存并同步，再次同店打卡在评分上方可见提醒并可点「用过了」；该提醒不会出现在门店公开评价中。
- [ ] **跨设备 Sync v2**：另一设备登录同账号下拉同步，确认份量规格、私人提醒、推荐理由与心愿关联状态完整同步。

---

## 七、应急回滚方案（安全零删库）

由于 `0004_v35_footprint_wish_archive.sql` 全部为**向后兼容的新增可选列**，v3.4.0 代码可以直接在包含 v3.5 列的数据库上正常运行。**严禁在回滚时删除表或执行 DROP COLUMN！**

如需紧急回滚到 `v3.4.0`：

```bash
# 1. 在临时目录或 detached HEAD 检出稳定版本 v3.4.0
git checkout v3.4.0

# 2. 重新构建并回滚 Cloudflare Worker（约 1 分钟生效）
pnpm build && pnpm run deploy

# 3. 回到正常分支
git checkout main
```

- **Sealos 回滚**：在 Sealos 应用管理中将镜像临时指定为上一版本 digest 或重新基于 `v3.4.0` 触发构建，保留 `/data` 持久卷不动。
- **验证回滚**：访问 `/api/health` 确认回到 `"protocolVersion": "3.4"` 且线上数据完整可读。
