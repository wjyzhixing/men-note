# 版本更新日志（CHANGELOG）

本文档汇总仓库全部 Git Tag（`v1.0.0` → 最新）的关键变更，每条均对应真实 Git Tag 与发布手册。

| Tag | 日期 | Commit | 核心内容 | 详细文档 |
| :--- | :--- | :--- | :--- | :--- |
| **v4.1.6** | 2026-12-20 | `v4.1.6` | ① 详情页支持「插画封面 + 实拍原图」多图轮播（含左右滑动/缩略图切换）与**点击全屏 Lightbox 预览**；② 面历日格与当日手账缩略图自动跟随首页封面（采用动漫插画即展示动漫图，恢复实拍自动切回）；③ 修复「帮我认面」线上 502（`reasoning.effort=low`、`max_tokens=900`、`llama-4-scout` 兜底与失败退额）及云端图 401 预览；前后端 `appVersion` 升级至 **`4.1.6`**（91 项测试全通） | [RELEASE_v4.1.md](./RELEASE_v4.1.md) |
| **v4.1.5** | 2026-12-19 | `f48dea8` | 重写 F9 为**纯 2D 日系可爱动漫扁平贴纸风（彻底破除照片描图与实体体积感）**：明亮不透明渐变汤盘 + 白色动漫高光点 + Q 版圆润勾线肉块 + 圆头粗面条 + 空心圆环葱花，`16:11` / `1:1` 均保留完整碗沿且零虚构配料；同步更新截图 `30`–`32`、`PRD.md`、`RELEASE_v4.1.md` 与 3 页 `MenNote-README.pdf` | [RELEASE_v4.1.md](./RELEASE_v4.1.md) |
| **v4.1.4** | 2026-12-19 | `8f63333` | 升级 F9 扁平 SVG 几何构图（碗径 54–55%，上下各留 ~23%）；补齐 `CHANGELOG.md`、`RELEASE_v3.4.md`、`RELEASE_v3.6.1.md` | [RELEASE_v4.1.md](./RELEASE_v4.1.md) |
| **v4.1.3** | 2026-12-19 | `3c1c2f2` | 补齐 `v4.1` 文档（`README.md`、`PRD.md`、`RELEASE_v4.1.md`）与 4 张真实「卤肉老卤面」2x Retina 截图（`29`–`32`） | [RELEASE_v4.1.md](./RELEASE_v4.1.md) |
| **v4.1.2** | 2026-12-19 | `1e06593` | 基于 `test` 账号「卤肉老卤面」线上实测调优 F9 提示词（碗径 60–61%，`16:11` / `1:1` 均保留完整碗沿，简化为扁平 SVG 风格） | [RELEASE_v4.1.md](./RELEASE_v4.1.md) |
| **v4.1.1** | 2026-12-19 | `72bcec5` | 同步纳入约饭邀请与投票修复（`MeetupCreateSheet`、`MeetupRoomModal`、`meetupInvite.ts`、`worker/src/meetup.ts` 及单元测试） | [RELEASE_v4.1.md](./RELEASE_v4.1.md) |
| **v4.1.0** | 2026-12-19 | `831ab6b` | F9「画一碗面 · 首页插画封面」全栈实现（`CoverArtSheet`、双端 `POST /api/ai/cover-image`、`0007_v41_cover_art.sql`、Sync v2 与 ZIP 备份支持、修复 `EntryFormSheet` `z-[55]` 层级遮挡） | [RELEASE_v4.1.md](./RELEASE_v4.1.md) |
| **v4.0.0** | 2026-12-19 | `bd350c8` | 「我的面食世界」：F6 可解释口味画像与忌口、F7 面友约饭与免登录限时投票、F8 城市吃面护照与隐私海报；新增 `0006_v40_world.sql` 与 3 页 `MenNote-README.pdf` | [RELEASE_v4.0.md](./RELEASE_v4.0.md) |
| **v3.7.0** | 2026-12-18 | `466bcca` | F5「时光手账」：吃面面历、月度报告与年度回忆、隐私优先本地海报分享工坊（零数据库迁移） | [RELEASE_v3.7.md](./RELEASE_v3.7.md) |
| **v3.6.1** | 2026-12-13 | `7a04d9f` | 「我的」页面新增版本检测与安全清缓存刷新升级能力（不删 IndexedDB 本机手账与照片） | [RELEASE_v3.6.1.md](./RELEASE_v3.6.1.md) |
| **v3.6.0** | 2026-12-12 | `a621e4e` | F4「随手记面」：30 秒快记、单图授权 AI 拍照识面、EXIF 补记、Dexie v6 多来源草稿箱与碎碎念润色（`0005_v36_quick_entry_vision.sql`） | [RELEASE_v3.6.md](./RELEASE_v3.6.md) |
| **v3.5.0** | 2026-12-11 | `20b677c` | 「我的面馆地图」：F1 我的吃面足迹与手绘海报、F2 智能想吃清单与打卡关联、F3 老店复吃档案与私人点单提醒（`0004_v35_footprint_wish_archive.sql`） | [RELEASE_v3.5.md](./RELEASE_v3.5.md) |
| **v3.4.0** | 2026-12-11 | `b5753dc` | 「可靠与安心」升级（R1–R7）：默认私密手账与公开快照隔离、多账号空间隔离、Sync v2 冲突保护、示例隔离、30 天回收站、完整离线 ZIP 备份、AI 严格条件引擎与到达打烊提醒（`0003_v34_reliability.sql`） | [RELEASE_v3.4.md](./RELEASE_v3.4.md) |
| **v3.3.0** | 2026-12-11 | `4e4e26f` | 新增可选百度 LBS v3 多源口碑融合（`BAIDU_ENABLED=1` 门控开关，海外默认关闭）及 v3.3 文档同步 | [PRD.md](./PRD.md) |
| **v3.2.0** | 2026-12-11 | `9dca053` | 站内高德 JS API 2.0 马卡龙交互地图、步行/骑行/公交地铁/驾车 4 模式路线规划及 `/_AMapService/*` 安全代理 | [PRD.md](./PRD.md) |
| **v3.1.0** | 2026-12-11 | `821b96c` | 高德实时天气工具、切页会话缓存、前端 `React.lazy` 分包提速与 Node 服务端 AI 工具对齐 | [AI_RECOMMEND_DESIGN.md](./AI_RECOMMEND_DESIGN.md) |
| **v3.0.0** | 2026-12-11 | `18fc0a8` | 上线 AI 选面小助手 4 阶段确定性 Workflow + Tools（SSE 流式推送与三重高可用兜底） | [AI_RECOMMEND_DESIGN.md](./AI_RECOMMEND_DESIGN.md) |
| **v2.2.0** | 2026-12-11 | `2323a9c` | 升级站酷快乐体标题、附近搜索高德超时熔断与后台静默补全 | [PRD.md](./PRD.md) |
| **v2.1.0** | 2026-12-11 | `f6a9c8c` | 接入高德 Web 服务 v5（评分、人均、营业时间、实拍图）与全网评价一键直达入口 | [PRD.md](./PRD.md) |
| **v2.0.0** | 2026-12-11 | `6581f98` | 接入腾讯位置服务（LBS）、附近找面、面友评价聚合与快捷复制（`0002_places_and_reviews.sql`） | [PRD.md](./PRD.md) |
| **v1.5.0** | 2026-12-11 | `9acda9d` | Cloudflare D1 与 Node SQLite 双向 LWW 云同步及 D1 定时备份快照 | [DB_OPS.md](./DB_OPS.md) |
| **v1.0.0** | 2026-12-11 | `abd785a` | 首个可追溯版本：离线吃面手账、动态四维打分、纸围裙彩蛋、想吃清单与 3 套 Canvas 打卡海报 | [PRD.md](./PRD.md) |
