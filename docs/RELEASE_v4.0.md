# 《麺と私 · 吃面手账》v4.0.0 发布与部署操作手册（Runbook）

> **适用版本**：`v4.0.0`（分支 `release/v4.0` · Annotated Tag `v4.0.0`）  
> **核心内容**：v4.0「我的面食世界」全栈迭代（详见 [PRD-v3.4-v4.0.md](./PRD-v3.4-v4.0.md) §08–§10）  
> - **F6 口味画像与忌口（AC22）**：近 90 天可解释口味观察（满 5 碗冷启动 + 单组 ≥3 样本，不从品类/晴天过度推断）、显式忌口与常避开店管理、AI 推荐冲突确认（「保留限制 / 仅这次放宽」）、全局「关闭历史个性化」与单次「本次不用历史偏好」在 Cloudflare Worker 与 Node 双端强制不读取历史画像、可选云端同步 `/api/preferences/taste`。  
> - **F7 面友约饭与限时投票（AC23）**：登录发起 2～5 家公开门店快照投票（绝不含私人备注/推荐理由/笔记）、截止时间 `min(createdAt+24h, mealAt-15m)` 且距开饭 ≤15 分钟拒绝并引导「复制约饭」、状态机 `voting → pending_decision → decided / revoked / expired`、首票锁定候选、好友免登录单浏览器匿名投票/改票去重、仅展示聚合票数无选民名单、定店后独立导航与各自私密「记一碗」、饭后 24 小时自动失效清理与发起人随时撤销；内置 `MEETUP_ENABLED` 独立门控开关。  
> - **F8 城市吃面护照（AC24）**：从「我的」进入（完整保留原有 8 枚成就），分「去过的城市」「尝过的流派」「常去的小店」三栏手绘橡皮章；点开追溯首次达成日期与全部依据手账；严格口径校验（`上海本帮面` 需显式流派、`拉面研究员` 按细分风格去重、`深夜食堂` 仅统计 `[22:00, 04:00)` 明确 `eatenTime`、`面食旅行家` 5 城去重且自煮不计城市/小店、`老地方` 10 个不同到店日）；提供「去补资料」快捷回填；编辑/删除/恢复动态重算且恢复不重复播放庆祝；纯本地隐私优先 Canvas 护照海报仅输出所选城市与印章。  
> **数据库变更**：新增纯增量迁移 [`worker/migrations/0006_v40_world.sql`](../worker/migrations/0006_v40_world.sql)（仅建 `user_taste_prefs`、`meetup_events`、`meetup_votes` 三张新表与索引，零修改既有表结构）；Node 端启动时由 `initV40SchemaNode` 自动幂等建表；前端 Dexie 零 schema 升版（沿用既有 `meta` 表按 `spaceId` 存储 `tastePrefs::${spaceId}` 与 `passportPrefs::${spaceId}` 并在 `clearSpaceData` 同步清理）。  
> **后端能力升级**：Cloudflare Worker 与 Node `/api/health` 同步更新为 `protocolVersion: "4.0"`、`appVersion: "4.0.0"`，新增 `capabilities.tasteProfile: true`、`capabilities.meetupVote`（受 `MEETUP_ENABLED` 控制）、`capabilities.passport: true`。

---

## 一、发版前质检清单（Pre-Flight）

```bash
cd men-note
pnpm typecheck && pnpm test && pnpm build && pnpm build:server
```

预期全部通过：
- `tsc --noEmit`（前端 / Worker / Node 三端 0 报错）
- `vitest run`：**12 test files, 68 passed (68)**（含 `v40-taste-profile.test.ts`、`v40-meetup-voting.test.ts`、`v40-passport.test.ts`，覆盖 AC22 / AC23 / AC24 与 Worker D1 + Node SQLite 双端同构校验）
- `vite build` & `tsc -p server/tsconfig.json` 0 错误通过

---

## 二、数据库迁移与环境变量门控

### 1. Cloudflare D1 纯增量迁移（后续合并主分支上线前执行）

```bash
# 1. 先备份远程生产 D1
pnpm run backup:d1

# 2. 本地验证 0006_v40_world.sql 迁移
pnpm db:migrate:local

# 3. 正式上线前应用到远程 D1（纯 CREATE TABLE IF NOT EXISTS，可安全重放）
pnpm db:migrate:remote
```

### 2. 独立功能门控开关

| 环境变量 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `MEETUP_ENABLED` | 开启（非 `0` / `false` / `off`） | 设为 `0` 或 `false` 时，`/api/health` 返回 `capabilities.meetupVote: false`，所有 `/api/meetups/*` 接口返回 `503`，前端自动隐藏「发起约饭」入口，用于紧急熔断 |

---

## 三、上线后验收要点（AC22 / AC23 / AC24）

### AC22 · 个人口味画像与忌口（F6）
- [ ] 近 90 天不足 5 碗处于冷启动状态不输出习惯推断，满 5 碗显示可解释依据与「看这 N 碗」，删回 4 碗立即退回冷启动。
- [ ] 仅写品类不推断汤底/软硬，仅写晴天不推断雨天；隐藏某条推断后不参与推荐且可恢复；「清除推断」与「重置长期偏好」分离。
- [ ] AI 选面命中与长期显式限制冲突的输入（如已设「不吃辣」却输入「重辣小面」）时，明确询问「保留限制 / 仅这次放宽（不改长期设置）」。
- [ ] 关闭「历史个性化」或点选「本次不用历史偏好」后，前端传 `disablePersonalization: true` 且 `tasteSummary: undefined`，Worker 与 Node 后端均跳过历史画像读取，同时继续严格执行 `no_spicy` / `avoid_ingredient` / `exclude_shop`。

### AC23 · 面友约饭与限时投票（F7）
- [ ] 登录发起 2～5 家候选；距开饭 ≤15 分钟被拒绝并引导直接「复制约饭」；创建前可预览公开卡片（不含私密手账、推荐理由、备注）。
- [ ] 好友通过 `/?meetup=<id>&t=<token>` 免登录打开即可匿名投票与改票，连点同一家仅计 1 票，两个浏览器看到一致的聚合票数且无选民名单。
- [ ] 首票提交后候选锁定；非发起人调用提前截止 / 定店 / 撤销返回 `403`；截止或定店后迟到投票返回 `409`。
- [ ] 发起人可在平票或零票时直接定店；定店后展示独立地图导航与各自私密「记一碗」（不回传活动页）；撤销或过饭后 24 小时后原链接仅示结束提示且清空投票与候选。

### AC24 · 城市吃面护照（F8）
- [ ] 从「我的」进入护照，原有 8 枚「面食成就印章墙」完整保留；三栏「去过的城市」「尝过的流派」「常去的小店」均可追溯首次达成日期与对应手账。
- [ ] 位于上海的店铺未标流派时不解锁 `上海本帮面`；`拉面研究员` 同种细分风格不重复计数；`深夜食堂` 严格按 `[22:00, 04:00)` 明确 `eatenTime`（夜晚天气图标不计入且可点「去补资料」）；自煮仅计流派/夜宵不计城市/小店；`老地方` 同日多碗仅推进 1 个到店日。
- [ ] 编辑、软删、恢复后动态重算印章状态，恢复已达成记录不会重复播放庆祝提示。
- [ ] 「分享海报」仅输出用户勾选的城市与印章，不含门店地址、坐标、路线、消费金额或手账正文。

---

## 四、快速回滚方案

1. **仅关闭约饭功能（秒级无迁移回滚）**：将 Cloudflare Worker / Node 环境变量 `MEETUP_ENABLED` 设为 `0` 并重启/重新部署，立刻关闭 `/api/meetups/*` 并隐藏客户端约饭入口，不影响其他所有模块。
2. **代码版本回滚**：由于 `0006_v40_world.sql` 为纯新增独立表（零修改既有表），直接回退至 `v3.7.0` 代码包即可完全兼容既有数据。
