# 《麺と私 · 吃面手账》v3.6.0 发布与部署操作手册（Runbook）

> **适用版本**：`v3.6.0 / v3.6.1`（`release/v3.6` 含 `v3.6.1` 手机端版本检测与清缓存刷新补丁；无新增数据库列变更）  
> **核心内容**：F4 随手记面（30 秒手动快记表单 · 单图授权脱敏 AI 拍照识面 · EXIF 拍摄日补记 · 多来源独立草稿箱 · 碎碎念原文对比润色 · 保存后「查看 / 补两句 / 做海报」即时反馈栏）  
> **数据库变更**：纯增量无破坏迁移 `worker/migrations/0005_v36_quick_entry_vision.sql`（仅 `ALTER TABLE entries ADD COLUMN` 4 个可空列：`noodle_origin`、`noodle_style`、`explicit_score`、`explicit_category`，**不删除/修改任何已有字段与生产数据**）  
> **客户端升级**：Dexie IndexedDB `v5 → v6`（新增 `entryDrafts` 多来源草稿表，自动迁移旧版单草稿并完整保留所有原有主键）

---

## 一、发版前检查清单（Pre-Flight）

```bash
cd men-note

# 1. 检出 v3.6.0 预发分支或 Tag
git fetch origin --tags
git checkout release/v3.6
git log -1 --oneline --decorate

# 2. 运行全量类型检查、35 项自动化测试、前端与 Node 服务端构建
pnpm typecheck && pnpm test && pnpm build && pnpm build:server

# 3. 演练本地 D1 迁移（确保 0005 无报错）
pnpm db:migrate:local
```

预期全部通过：
- `tsc --noEmit`（前端 / Worker / Node 三端 0 报错）
- `vitest run`：**35 passed (35)**（涵盖 AC18 魔数校验/并发锁/每日配额/独立开关/改名保护、EXIF 二进制解析、AC19 Dexie v6 多来源草稿与 Node Sync v2 v3.6 字段往返）
- `vite build` & `tsc -p server/tsconfig.json` 成功

---

## 二、可选环境变量与视觉服务开关（Worker / Sealos 双端通用）

v3.6 视觉识面接口 `/api/ai/vision-recognize` 与笔记润色接口 `/api/ai/polish-note` 采用**独立门控 + 多级容错**设计，**无需新增必填密钥即可上线**；如需配置专用视觉模型或临时关闭识图，可按需设置以下 Secret / 环境变量：

| 变量名 | 是否必填 | 说明 |
| :--- | :--- | :--- |
| `VISION_ENABLED` | 选填 | 独立视觉能力开关；设为 `0` 或 `false` 时 `/api/health` 返回 `visionRecognize: false`，`/api/ai/vision-recognize` 返回 `503 VISION_DISABLED`，前端手动快记路径 100% 不受影响 |
| `VISION_BASE_URL` | 选填 | 独立 OpenAI 兼容视觉接口地址（未配置时复用 `AI_BASE_URL`） |
| `VISION_API_KEY` | 选填 | 视觉接口密钥（未配置时复用 `AI_API_KEY`） |
| `VISION_MODEL` | 选填 | 多模态视觉模型名（如 `gpt-4o-mini`、`qwen-vl-plus`；Cloudflare Worker 若主通道不支持视觉输入，自动降级至 Workers AI `@cf/meta/llama-3.2-11b-vision-instruct`） |
| `BAIDU_ENABLED` | 选填 | 维持既有规则：海外 Cloudflare 节点**不配置**（保持静默关闭） |

> **零留存隐私承诺**：`/api/ai/vision-recognize` 仅在内存中校验 JPEG/PNG/WebP 真实魔数与 ≤2.5 MB 体积后透传脱敏副本，**不写入 D1/R2/磁盘，不输出图片内容到日志**。

---

## 三、正式上线操作步骤（Cloudflare 主站 + Sealos 国内节点）

### 1. 合并 `release/v3.6` 至 `main`（待确认上线窗口后执行）

```bash
git checkout main
git pull --ff-only origin main
git merge --ff-only release/v3.6
git push origin main
```

### 2. Cloudflare Workers + D1 一键安全升级

推荐使用内置安全升级脚本（自动完成「本地质检 → 远程 D1 备份与行数留底 → `0005` 增量迁移 → Worker 部署 → 线上 `/api/health` 与私密图 401 抽检」）：

```bash
# 1. 先做只读预演（不改线上库、不部署）
pnpm run upgrade:cf -- --dry-run

# 2. 如需配置独立视觉模型 Secret（可选）
# npx wrangler secret put VISION_MODEL
# npx wrangler secret put VISION_BASE_URL
# npx wrangler secret put VISION_API_KEY

# 3. 正式执行升级（会提示交互确认）
pnpm run upgrade:cf
```

### 3. 线上健康与安全抽检

```bash
# 1. 确认协议版本升级到 3.6 且 quickEntry / visionRecognize / notePolish 符合预期
curl -sS https://noodle.whmjack.cc.cd/api/health

# 2. 验证私密照片未带 Token 仍严格返回 401
curl -i -sS https://noodle.whmjack.cc.cd/api/uploads/nonexistent-private-check.jpg | head -n 5

# 3. 验证识图接口拒绝伪造文件头（应返回 400 UNSUPPORTED_FORMAT）
curl -sS -X POST https://noodle.whmjack.cc.cd/api/ai/vision-recognize \
  -H "Content-Type: application/json" \
  -d '{"requestId":"smoke","imageDataUrl":"data:image/jpeg;base64,PGh0bWw+bm88L2h0bWw+"}'
```

### 4. Sealos 国内直连节点升级

等待 GitHub Actions `Build and Push Docker Image` 构建完成 → 在 Sealos 杭州区重启 `men-note` 拉取最新镜像。Node 服务端启动时由 `initV34SchemaNode` 自动幂等新增 `entries` 的 4 个 v3.6 列，无需手工执行 SQL；随后请求 `https://vstanvxhhpvq.sealoshzh.site/api/health` 确认 `"protocolVersion": "3.6"`。

---

## 四、上线后真机冒烟验收清单（AC18 & AC19）

- [ ] **存量无损**：已登录账号刷新后原有手账、照片、想吃清单数量与同步状态完整无损。
- [ ] **30 秒手动快记**：点 `+ 记一碗`，品类与总分初始为未选/未评（绝不默认 4.5 分与日式拉面），留空店名保存后显示「未标记门店」且不生成虚假分店；保存瞬间弹出 **`已收进手账 · [查看] / [补两句] / [做海报]`**。
- [ ] **单图授权识面（AC18）**：选 2~4 张本地图零网络请求；点「帮我认面」只选第 2 张，核对发送前脱敏预览与处理说明；识别期间手改面名，返回后默认「保留我的 / 采用建议」不静默覆盖；取消或切换图片丢弃旧结果。
- [ ] **EXIF 拍摄日与多来源草稿（AC19）**：选历史原图后出现两行清晰「按拍摄日补记 / 仍选今天」提示且不套用实时天气；从想吃清单拔草写一半退出，再手动新建另一碗并保存，原拔草草稿完整保留。
- [ ] **碎碎念润色**：展开精细记录输入关键词点击「帮我润色」，核对原文与润色对比卡片，测试「采用润色」与「撤销润色」。

---

## 五、回滚方案（零数据丢失）

`0005_v36_quick_entry_vision.sql` 全部为可空增量列，完全向前兼容 `v3.5.0`：

1. 若仅需关闭拍照识面功能，无需回滚代码——直接执行 `npx wrangler secret put VISION_ENABLED` 并输入 `0` 即可秒级降级为纯手动快记。
2. 如需整包回退代码，签出 `v3.5.0` 执行 `pnpm run deploy`（Cloudflare）或回退 Sealos 镜像即可，**切勿删除已迁移的 D1 列**。
