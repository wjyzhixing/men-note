# MenNote v4.1 发布说明（F9 · 画一碗面 · 首页插画封面 & 约饭修复）

- **分支与标签**：已合并至 `main` 与 `release/v4.1`（`v4.1.0` `831ab6b` → `v4.1.1` `72bcec5` 约饭修复 → `v4.1.2`–`v4.1.4` 提示词/文档迭代 → `v4.1.5` `f48dea8` 纯 2D 动漫贴纸风定稿 → `v4.1.6` 详情页轮播与全屏 Lightbox + 面历自动跟随首页封面 + 帮我认面修复）
- **协议 / 应用版本**：`protocolVersion: "4.1"` / `appVersion: "4.1.6"`
- **线上状态**：**已上线生产**（`https://noodle.whmjack.cc.cd`，Worker Version ID `ec9c3dc1-40aa-445b-9639-385efcd333e5`）；`IMAGE_API_KEY` 已通过 Worker Secret 配置，`/api/health` 返回 `coverImage: true, coverImageHost: "xuseny.online"`。
- **远端 D1 备份与迁移**：
  - 备份：`../men-note-backups/men-note-d1-2026-12-19_040528.sql`（2.1M）
  - 迁移：`0007_v41_cover_art.sql`（线上已执行 4 条命令，1.10ms）

## 0. 实机截图（iPhone 390×844 · 真实「卤肉老卤面」实拍与 v4.1.5 日系 2D 动漫贴纸风生成图）

<table>
  <tr>
    <td align="center" width="25%"><img src="./screenshots/29-cover-consent.png" width="180" alt="授权与裁剪" /><br/><sub>授权与裁剪预设</sub></td>
    <td align="center" width="25%"><img src="./screenshots/30-cover-result.png" width="180" alt="对比与裁切预览" /><br/><sub>对比与 16:11 / 1:1 预览</sub></td>
    <td align="center" width="25%"><img src="./screenshots/31-cover-home-journal.png" width="180" alt="手账流首页" /><br/><sub>手账流插画封面</sub></td>
    <td align="center" width="25%"><img src="./screenshots/32-cover-home-polaroid.png" width="180" alt="拍立得首页" /><br/><sub>拍立得插画封面</sub></td>
  </tr>
</table>

---

## 1. 核心功能与变更清单

### 1.1 前端体验（F9）
- **`src/components/CoverArtSheet.tsx`**（新增）：
  - 与「帮我认面」完全分离的第三方授权记录（`men-note:cover-art-consent:v1`），按 `serviceHost` 存储，切换网关域名时重新提示；
  - 默认参考 `photos[0]`，多图支持任选 1 张参考且**不改变相册顺序**；
  - 复用 `prepareSanitizedVisionCopy` 清理 EXIF/GPS 并缩放至 ≤1200px / ≤2.5MB，提供「整张图 / 聚焦中心面碗 / 上半碗 / 下半碗」裁剪预设，兼容本地 `data:` 与云端受保护 `/api/uploads/*` 图片；
  - 明确告知「仅将这张照片的处理副本发给 `<host>`，用来画封面」，不附带日记、位置、账户或其他照片；
  - 支持「正在画这碗面…」90 秒非阻塞等待（可收起继续填表 / 取消生成 / 防重复提交 / 切图与切账号自动丢弃过期结果）；
  - 结果页提供「并排对照 / 插画原图 / 实拍参考」切换及 **手账流 16:11**、**拍立得 1:1** 真实卡片裁切预览，便于核查碗沿与浇头是否完整；
  - 「再画一张」需先经过内联额度提醒确认；仅点击「设为首页封面」并保存手账后才更新首页封面。
- **`src/components/EntryFormSheet.tsx`**：
  - 选图压缩后在「帮我认面」旁展示「生成插画封面 / 调整插画封面」；
  - 已保存插画时展示状态条，支持一键「恢复实拍封面 / 用插画封面」，无需重新生成；
  - 删除当前插画的来源照片时，弹出内联确认是否一并移除关联插画；
  - **顺带修复 P0 层级 Bug**：将外层容器从 `z-50` 提升至 `z-[55]`（此前与位于其后的 `EntryDetailView` 同为 `z-50`，从详情页点「编辑」时表单与子弹窗会被压在详情页下方）。
- **`src/components/NoodleCard.tsx` & `src/components/AuthImage.tsx`**：
  - `NoodleCard` 在「手账流」与「拍立得」视图中优先展示已采用的插画，保留评分与印章，**不叠加 `film-filter` 胶片滤镜**、**不显示 `1 / N` 实拍角标**；
  - `AuthImage` 新增 `onMediaError` 回调（以 ref 持有避免重复请求），插画缺失或加载失败时自动按 `coverArt -> photos[0] -> 无图样式` 逐级回退；
  - 点开详情页仍按原序展示完整实拍 `photos[]`。
- **`src/components/EntryDetailView.tsx`**：
  - `v4.1.6` 升级为「已采用插画封面 + 实拍原图」多图轮播（不改写 `photos[]`，插画标「插画封面」且不叠加胶片滤镜，支持左右按钮/触控滑动/缩略图切换），并新增**点击全屏 Lightbox 预览**（支持全屏切图、ESC/键盘方向键与点击背景关闭）；
  - 顺带优化示例手账提示条换行，避免 `"份"` 单字孤立换行。
- **`src/components/NoodleCalendarView.tsx` & `src/utils/timeJournal.ts`**：
  - `v4.1.6` 新增 `resolveEntryHomeCover`，面历日格缩略图与当日手账列表缩略图均自动跟随首页封面选择（采用动漫插画即展示动漫图、无胶片滤镜；恢复实拍自动切回）。
- **`worker/src/ai/vision.ts` & `server/src/v36.ts` & `src/components/VisionPhotoSheet.tsx`**（`v4.1.6` 纳入）：
  - 修复「帮我认面」线上 502（补齐 `reasoning: { effort: 'low' }`、`max_tokens: 900`、18s 超时、失败退额与 `@cf/meta/llama-4-scout-17b-16e-instruct` 兜底）及编辑云端已同步手账时预览 401 问题。
- **数据同步与备份**：
  - `src/types/noodle.ts`、`src/services/sync.ts`、`src/utils/backup.ts`、`src/utils/image.ts`、`src/services/api.ts` 新增私密字段 `coverArt`、`coverArtSource`、`coverMode: 'photo' | 'illustration'`，不占用 4 张实拍名额，不流入公开评价、面历、报告或海报；
  - Sync v2 自动将内联 `coverArt` 私有上传至 `/api/uploads` 并在照片替换后重映射 `coverArtSource`；ZIP 备份独立打包与恢复 `coverArt`。

### 1.2 双端后端与数据库（Worker D1 + Node 22 SQLite）
- **新增增量迁移**：`worker/migrations/0007_v41_cover_art.sql`（向 `entries` 追加 `cover_art`、`cover_art_source`、`cover_mode` 三列）。
- **新增接口**：`POST /api/ai/cover-image`（`worker/src/ai/coverImage.ts`、`server/src/v41.ts`）：
  - 统一 `multipart/form-data` 调用 `${IMAGE_BASE_URL}/images/edits`（默认 `https://xuseny.online/v1`，`model=gpt-image-2`，`size=1024x1024`，`quality=low`，`n=1`），服务端固定示例画风提示词；
  - **严禁回退 `/images/generations`**，**严禁自动重试**；
  - 超时 90s，单用户并发锁 + `requestId` 去重，每日额度（登录 12 / 匿名 4，失败自动退回额度）；
  - 输出 Base64 严格解码、魔数校验（PNG/JPEG/WebP）与尺寸校验（256–4096px），日志仅输出 `{ requestId, status, durationMs }`。
- **Sync v2 与回收站清理**：`worker/src/syncV2.ts`、`server/src/v34.ts` 同步读写三列，并在 `purge` 及过期回收站清理时将三列置 `NULL`；`initV34SchemaNode` 同步补齐 `cover_art` / `cover_art_source` / `cover_mode` 列以兼容旧测试与独立启动。
- **健康检查**：`/api/health` 返回 `capabilities.coverImage` 与 `capabilities.coverImageHost`（未配置 `IMAGE_API_KEY` 或显式 `IMAGE_ENABLED=false` 时为 `false`，接口返回 `503 IMAGE_DISABLED`）。

---

## 2. 环境变量与 Cloudflare Secret 配置

> 请勿将 `IMAGE_API_KEY` 写入前端代码、Git 仓库或与 `AI_API_KEY` 混用。

| 变量名 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `IMAGE_API_KEY` | *(必填，空则关闭功能)* | 生图服务独立密钥，通过 `npx wrangler secret put IMAGE_API_KEY` 或容器环境变量注入 |
| `IMAGE_ENABLED` | 开启（有密钥时） | 设为 `false` / `0` / `off` 可随时紧急熔断，不影响记面与识面 |
| `IMAGE_BASE_URL` | `https://xuseny.online/v1` | 图生图网关地址（支持按服务域名变更自动重新触发用户授权） |
| `IMAGE_MODEL` | `gpt-image-2` | 模型标识 |
| `IMAGE_QUALITY` | `low` | 生成质量档位 |

---

## 3. 验证记录

- **类型检查**：`pnpm typecheck`（前端 + Worker + Node Server）通过。
- **自动化测试**：`pnpm test` **14 个测试文件 / 89 项测试全部通过**（含新增 `tests/v41-cover-image.test.ts` 15 项与 `v4.1.1` 约饭修复测试 `tests/v40-meetup-invite.test.ts` 4 项）。
- **线上真实图生图验收（`test` 账号「卤肉老卤面」实拍图，`gpt-image-2`）**：
  - **v1**：`22.66s`（1.41 MB），内容忠实无虚构配料、去杂物干净，但碗径占 85–87% 导致 `16:11` 居中裁切切到上下碗沿，且微纹理偏密；
  - **429 限流验证**：复测触发上游 `429`，Worker 严格执行零重试零回退，返回 `QUOTA_EXCEEDED` 并退还额度；
  - **v2 留白初调**（`v4.1.2` `1e06593`）：`21.91s`（1.04 MB），碗径 60–61%，`16:11` 可完整保留但上缘仅 ~1.4%，画风仍偏手绘；
  - **v3 二次元扁平 SVG 造型调优**：`21.39s`（986 KB），画风高度贴合示例贴纸，但末尾构图词导致碗径回弹到 ~76%；
  - **v4 构图定稿**（`v4.1.4` `8f63333`）：`21.35s`（886 KB），碗径 54–55%、上下留白 ~23%，但碗内卤肉仍略带实拍照片描图与实体体积感；
  - **v5 破除描图 · 纯 2D 日系动漫扁平贴纸风定稿**（`v4.1.5`）：`24.0s`（**968 KB**），强制仅将照片作配料清单、从零重绘为纯 2D 赛璐璐扁平动漫图标——明亮不透明琥珀金渐变汤盘 + 白色动漫高光点、圆润深棕勾线 Q 版卤肉块、圆头粗面条、Q 版青菜与均匀空心圆环葱花，`16:11` 与 `1:1` 均完整保留碗沿且零虚构配料。
- **构建与迁移检查**：`pnpm build`、`pnpm build:server` 及线上 `0007_v41_cover_art.sql` 执行通过。
- **浏览器 QA 与文档截图**：
  - 320 / 390 / 430px 宽度下 `EntryFormSheet`、`CoverArtSheet` 全部零水平溢出；
  - 发现并修复了 `EntryFormSheet` 被 `EntryDetailView` 遮挡的 P0 层级 Bug；
  - 已更新 4 张真实流程截图（`29-cover-consent.png` ～ `32-cover-home-polaroid.png`）。

---

## 4. 约饭修复与快速回滚

- **`v4.1.1`（`72bcec5`）**：同步纳入 `src/components/MeetupCreateSheet.tsx`、`src/components/MeetupRoomModal.tsx`、`src/services/meetupInvite.ts`、`worker/src/meetup.ts` 及相关测试的约饭邀请与投票修复。
- **仅关闭生图功能（秒级）**：设置 `IMAGE_ENABLED=false` 并重新部署 Worker；已生成的插画与实拍记录不受影响。
- **应用版本回滚**：回滚至 `v4.0.0`（`bd350c8`）。因 `0007_v41_cover_art.sql` 为纯可空增量列，无需回滚数据库结构。
