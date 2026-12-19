# 《麺と私 · 吃面手账》产品需求文档（PRD）

> **版本**：v4.0.0（我的面食世界：F6 可解释个人口味画像与忌口 · F7 面友约饭与免登录限时投票 · F8 城市吃面护照与隐私优先本地海报；前置覆盖 v3.7 时光手账、v3.6 随手记面与 AI 识面、v3.5 足迹地图与复吃档案、v3.4 可靠与安心全栈底座，详见 [PRD-v3.4-v4.0.md](./PRD-v3.4-v4.0.md) §08–§10）  
> **目标形态**：iOS 移动端优先 Web App / PWA（支持 Safari「添加到主屏幕」离线类原生体验）  
> **主开发架构**：Cloudflare Workers + D1 + Workers AI（兼容 Node 22 SQLite Docker 容器一键部署）  
> **位置与地图服务**：腾讯位置服务 WebService API（搜店/定位/路线主通道）+ 高德 Web服务 v5（口碑/天气/路线兜底）+ 高德 JS API 2.0（马卡龙手账风交互底图，经 `/_AMapService/*` 安全代理鉴权）  
> **灵感来源**：电影《花束般的恋爱》中八谷绢的个人拉面博客《麺と女子大生》  
> **核心定位**：温柔可爱的日系文艺手账风个人面食打分本，集 **随手记面 + 打卡海报 + 附近找面地图与站内路线规划 + AI 实时天气选面 + 跨手机云端同步** 于一体。

---

## 变更记录

| 版本 | 日期 | 核心更新内容 |
| :--- | :--- | :--- |
| v1.0 | 2026-12-10 | 完成个人面食手账、动态四维打分、纸围裙彩蛋、Canvas 三套打卡海报、想吃清单、红黑榜、成就勋章及 iOS PWA 离线外壳 |
| v1.5 | 2026-12-10 | 新增 Cloudflare Workers + D1 / Node 22 SQLite 同构后端与前端离线优先（IndexedDB v2）双向 LWW 云同步 |
| **v2.0** | **2026-12-10** | **接入腾讯位置服务（LBS），新增「附近」模块：精准定位搜附近面馆/餐馆、自有与匿名面友双轨评价评分、一键复制店名/地址/约饭文案、一键导航、记面联动选店及 Cloudflare Secret 安全代理架构** |
| **v2.1** | **2026-12-10** | **接入高德 Web服务 v5（AMAP_WEB_KEY Secret），并行融合高德评分、人均消费、营业时间、招牌标签与门店实拍图，支持「评分最高」按真实口碑排序，并在门店详情页新增「多平台口碑对照 + 大众点评/小红书/美团/高德一键直达看真实评价」** |
| **v3.0** | **2026-12-10** | **上线「AI 选面小助手（Workflow + Tools）」：4 阶段流式工作流（DeepSeek 主模型 + Cloudflare Workers AI + 本地规则三重兜底），结合个人手账避雷/想吃清单、腾讯搜店、高德评分/营业状态零幻觉推荐附近真店卡片，详见 [AI_RECOMMEND_DESIGN.md](./AI_RECOMMEND_DESIGN.md)** |
| **v3.1** | **2026-12-11** | **性能与体验升级：AI 新增高德实时天气工具与 `low` 思考档位提速；附近页与 AI 推荐增加 `sessionStorage` 切页零延迟缓存；前端 8 个重型模块 `React.lazy` 懒加载拆包（主包 556KB → 282KB）；新增暖纸风全局 `ErrorBoundary`；Node 服务端 AI 对齐真实工具调用** |
| **v3.2** | **2026-12-11** | **新增基础 LBS 站内交互地图与多模式路线规划：接入高德 JS API 2.0 马卡龙暖色调地图（Worker `/_AMapService/*` 安全代理 `jscode` 零前端暴露），新增「附近找面」列表/地图双视图切换与门店详情页「怎么过去」4 模式路线规划（步行/骑行/公交地铁/驾车），腾讯主通道 + 高德兜底 + 边缘与前端双层缓存** |
| **v3.3** | **2026-12-11** | **新增可选百度 LBS v3 多源口碑融合（`BAIDU_LBS_AK` + `BAIDU_ENABLED=1` 门控开关）：支持并发融合百度地图评分、评论数、人均与详情入口；海外 Cloudflare 节点默认关闭且隐藏百度 UI，后续迁移国内直连服务器即可一键开启** |
| **v3.4** | **2026-12-11** | **完成「可靠与安心」全栈改造（R1–R7）：默认私密手账与独立 `public_contributions` 公开快照隔离（含 Bearer 私密照片鉴权与离线优先撤回）、Dexie v4 多账号本地空间隔离与游客幂等合并、Sync v2 单调 `change_seq` / 冲突解决弹窗 / `localRev` 防覆盖、示例数据彻底退出统计与备份、30 天回收站与彻底删除防复活、含 SHA-256 校验的离线完整 ZIP 归档与导入差异预演、AI 否定优先硬条件引擎及路线到达打烊提醒（Cloudflare Worker + Node/Sealos 双端对齐，详见 [PRD-v3.4-v4.0.md](./PRD-v3.4-v4.0.md)）** |
| **v3.5** | **2026-12-12** | **完成「我的面馆地图」全栈改造（F1–F3，预发分支 `release/v3.5` + Tag `v3.5.0`，已上线主站）：F1「我的吃面足迹」地图/列表等价视图、6 态筛选与缩放聚合、独立「待补位置」批量绑定撤销、纯本地 Canvas 手绘示意足迹海报（默认隐去精确地址/定位/备注/避雷店）；F2 智能想吃清单（共用编辑小卡保留推荐理由与备注分栏、防重与按店归组、附近/商圈想吃提醒横条、打卡前「这次吃到了哪一碗」原子关联及删/恢复手账 `entry_removed` 生命周期）；F3「老店复吃档案」（按唯一日期统计到店日数、私人「下次记得」点单提醒、「照上次点」精准预填、店内面单别名合并与撤销、评分折线图、同规格涨跌价对比与「常去面馆」榜单）；新增纯增量迁移 `0004_v35_footprint_wish_archive.sql`、Dexie v5 `shopPrefs` 与 10 项 v3.5 自动化测试（共 24 项全通）** |
| **v3.6** | **2026-12-13** | **完成「随手记面」全栈改造（F4，Tag `v3.6.0`，已合并 `main` 并上线生产）：30 秒快记表单（顶部固定单手保存与防重复提交锁、压缩进度条防丢图、品类与总分新建默认未选防统计污染、常去店快捷胶囊、空店名展示「未标记门店」不造虚假分店、「展开精细记录」记住展开偏好、四维默认关闭、新增「面款与足迹」流派/风格、保存后即时弹出「查看 / 补两句 / 做海报」）；单图授权 AI 拍照识面 `VisionPhotoSheet`（选图零请求、N 选 1 + 聚焦裁剪 + 脱敏副本预览与透明处理说明、不阻塞收起等待/取消/10 秒重试、切图/切账号丢弃旧响应、改名防覆盖「保留我的 / 采用建议」、分离可见配料与主观口感词）；EXIF `DateTimeOriginal` 本地拍摄日补记提示（绝不使用 `file.lastModified`）；Dexie v6 `entryDrafts` 多来源独立草稿箱（`manual`/`wish`/`repeat`/`shop` 隔离 + `QuotaExceededError` 显式兜底）；碎碎念可选「帮我润色」原文对比与一键撤销；Worker / Node 双端新增 `/api/ai/vision-recognize`（魔数/2.5MB 校验、单并发锁、每日额度、`VISION_ENABLED` 独立开关、零存图零日志）、`/api/ai/polish-note` 与纯增量迁移 `0005_v36_quick_entry_vision.sql`（35 项自动化测试全通）** |
| **v3.6.1** | **2026-12-13** | **新增手机浏览器 / iOS PWA「版本检测与刷新升级」能力（Tag `v3.6.1`）：`/api/health` 双端输出 `appVersion` 并设置 `Cache-Control: no-store` 防 CDN/SW 缓存；Workbox 启用 `skipWaiting` + `clientsClaim` + `cleanupOutdatedCaches`；新增 `src/utils/appUpdate.ts` 与「我的 → 手账设置与隐私备份 → 版本检测与刷新升级」卡片，支持实时比对线上最新版本与等待中的 Service Worker，并在联网守卫下仅注销 SW 与清理静态代码缓存（100% 保留 IndexedDB 本机手账与照片），解决手机端难以清缓存进入新版的问题（41 项自动化测试全通）** |
| **v3.7.0** | **2026-12-18** | **完成「时光手账」全栈迭代（F5，详见 [PRD-v3.4-v4.0.md](./PRD-v3.4-v4.0.md) §07，零数据库迁移）：面账页视图菜单升级为「手账流 / 拍立得 / 面历」并新增「我的 → 时光手账 · 吃面报告」入口；`NoodleCalendarView` 周一起始七列月历（当天最近有图封面/手绘面碗、多碗角标、今天描边、选中态、年月快跳、继承首页搜索与分类筛选并保持月报完整周期、当日按 `eatenTime` 排序列表、过去空白日一键「补记这一天」且未来日期禁止保存）；`TimeReportModal` 按 01–06 顺序呈现月报与年报（封面挑图/手绘兜底、删图提示、探店与全历史首次到店、同分/常去并列保留、分母显式标注、花费全缺隐藏与 `¥0` 计入、严格仅用显式 `eatenTime` 统计时段绝不误判夜间补记为夜宵、手选最想再看手账/3 个年度瞬间/来年想吃的面、单碗回忆模式避免无依据趋势、跨年与闰日 `2024-02-29` 精确支持、已完成月份可关闭一次回顾卡）；`ReportPosterModal` + `reportPosterRenderer` 纯本地 Canvas 分享工坊（月度 3:4 双布局、年度 9:16 双风格 4 页逐页导出、首次进入仅展示标题/计数/插画、一键「全部隐藏」、绝不写入地址/坐标/账号/同行人/原始日记、缺图提示替换或改插画、渲染失败自动降分辨率兜底、仅记录发起分享且取消保留预览）；偏好与回顾关闭状态按 `spaceId` 隔离于 Dexie `meta` 并随 `clearSpaceData` 清理；Worker / Node `/api/health` 同步升级至 `protocolVersion: "3.7"`、`appVersion: "3.7.0"` 与 `capabilities.timeJournal: true`（54 项自动化测试全通）** |
| **v4.0.0** | **2026-12-18** | **完成「我的面食世界」全栈迭代（F6–F8，分支 `release/v4.0` + Tag `v4.0.0`，详见 [PRD-v3.4-v4.0.md](./PRD-v3.4-v4.0.md) §08–§10）：F6「口味画像与忌口」（近 90 天可解释洞察、≥5 碗冷启动与单组 ≥3 样本、显式忌口与常避开店、AI 选面冲突确认「保留限制 / 仅这次放宽」、全局关闭个性化与「本次不用历史偏好」在 Worker D1 与 Node 双端强制跳过历史画像、可选云端同步 `/api/preferences/taste`）；F7「面友约饭与限时投票」（登录选 2～5 家公开快照、截止 `min(createdAt+24h, mealAt-15m)`、距开饭 ≤15 分钟拒绝并引导复制约饭、首票锁定、好友免登录单浏览器匿名投票/改票去重、仅聚合票数无选民名单、定店独立导航与私密「记一碗」、饭后 24h 自动清理与随时撤销、`MEETUP_ENABLED` 独立门控、Worker D1 + Node SQLite 双端对齐）；F8「城市吃面护照」（从「我的」进入并保留原有 8 枚成就、三栏「去过的城市 / 尝过的流派 / 常去的小店」手绘橡皮章、可追溯首次达成日期与全部依据手账、严格口径含 `[22:00, 04:00)` 显式时刻与分店去重到店日、「去补资料」回填、删改恢复重算且恢复不重复庆祝、纯本地隐私优先 Canvas 护照海报）；新增纯增量迁移 `0006_v40_world.sql`、Dexie `meta` 空间隔离键 `tastePrefs`/`passportPrefs`、`/api/health` 升级 `protocolVersion: "4.0"` / `appVersion: "4.0.0"`（68 项自动化测试全通）** |

---

## 1. 产品背景与核心体验

### 1.1 目标用户与核心场景
- **目标用户**：喜欢探索各类面馆与日常餐馆、偏爱日系温柔手账审美、习惯随手拍食物并给每一碗面认真打分的女生。
- **典型使用场景**：
  1. **走在街上找面吃（v2.0 核心新增）**：「附近有什么好吃的面馆/饭店？」打开「附近」自动定位，按距离或风味（拉面/拌面/意面/粉类/全部餐馆）筛选周边店铺，一眼看到自己或面友打过的分与评价，**一键复制店名/地址发闺蜜约饭**，或直接点导航出发。
  2. **探店刚吃完（30 秒极速打卡）**：在「记一碗」里一键点选当前附近的面馆自动填入店名与地址，拍图、给面条与汤底打分、盖橡皮章、写两句碎碎念。
  3. **分享安利 / 避雷**：一键生成「花束手账 / 日式面馆小票 / 极简拍立得」2x 高清打卡海报发小红书或朋友圈。
  4. **换手机不丢数据**：平时离线秒开秒记，登录极简账号后自动与 Cloudflare D1 双向同步。

### 1.2 产品气质与电影致敬彩蛋
- **克制的文艺可爱**：暖白纸感背景（`#FAF6F0`）+ 手绘 SVG 图标 + 和纸胶带 + 橡皮印章，新增加的「附近」定位搜索模块严格延续同一套暖纸手账视觉语言，避免冰冷的工具地图风。
- **《花束般的恋爱》彩蛋**：保存吃面记录后随机弹出温柔轻提示（如「记好啦！走出店门前记得摘下纸围裙哦」），可随时在设置中关闭。

---

## 2. 信息架构与核心流程（v2.0 升级）

### 2.1 底部导航结构（5 栏居中对称，单手拇指友好）
为给高频使用的「附近找面」提供一触即达的入口，底部导航升级为对称的 **4 Tab + 居中大按钮** 布局（适配 iPhone Home 条安全区）：

| 位置 | 模块名称 | 核心职责 |
| :--- | :--- | :--- |
| 左 1 | **面账** | 吃面记录时间流 / 拍立得墙、关键词搜索、品类/分数筛选 |
| 左 2 | **附近**（新增） | 腾讯位置服务定位、搜附近面馆/餐馆、看评分评价、一键复制店名/地址、一键导航与快速打卡 |
| 居中突出按钮 | **记一碗（+）** | 弹出渐进式打分表单（新增「选附近面馆」快捷填店 & 公开评价开关） |
| 右 1 | **清单** | 想吃清单（Wish List，新增地址一键复制与导航）+ 私藏红黑榜 |
| 右 2 | **我的** | 口味报告、成就印章墙、云端账号同步、JSON 备份与彩蛋设置 |

### 2.2 v2.0 核心用户流（含「附近找面」闭环）

```mermaid
flowchart LR
    A["进入「附近」Tab"] --> B["获取位置（GPS + WGS84转GCJ02 / IP兜底 / 手动搜商圈）"]
    B --> C["请求 Cloudflare Worker /api/places/nearby"]
    C --> D["腾讯 LBS 检索周边面馆/餐馆 + 聚合 D1 评分评价"]
    D --> E["展示附近店铺卡片（距离 / 地址 / 评分 / 标签）"]
    E --> F["一键复制店名 / 地址 / 店名+地址"]
    E --> G["一键导航（苹果 / 高德 / 腾讯地图）或拨号"]
    E --> H["加入想吃清单（带入地址与坐标）"]
    E --> I["「我吃过 · 去打分」自动带入店名与 poiId"]
    I --> J["完成打分保存 → 反哺该店评分与面友评价"]
```

---

## 3. 核心功能需求

### 3.1 首页「面账」（已实现）
- 暖纸头部（手绘拉面 Logo +「麺と私」标题 + 云端同步状态胶囊 + 累计碗数徽章）。
- **博客手账流 / 拍立得双列墙**一键切换，支持关键词搜索、按时间/高分/价格排序、按 8 大面食品类/红榜/必二刷/在家自煮筛选。
- 首次打开预置 3 篇《花束》风示例手账，可一键清空或重新加载。

### 3.2 「记一碗」打分与手账编辑页（v2.0 增强）
在原有 10 秒极速打卡、1–4 张照片压缩、暖胶片滤镜、0.5 步进面碗打分、动态四维小项、8 枚橡皮印章与草稿恢复基础上，v2.0 新增：
1. **「📍 选附近面馆」快捷填店**：在「店名 / 地点」输入框右侧新增一键定位选店按钮，弹出附近 1km 内面馆列表，点选后自动回填 `shopName`、`shopAddress`、`poiId`、`shopLat`、`shopLng`，彻底告别手打长店名。
2. **「分享到附近面友评价」隐私开关**：
   - 开启时（仅在非自煮且关联了店铺时展示，默认开启、可随时关闭），该条记录的评分、四维分、标签与碎碎念会以**匿名脱敏昵称**（如 `小*`）计入附近面馆的口碑评分与评价流；
   - 关闭时完全私密，仅在用户自己的手账与「我吃过」徽章中可见。

### 3.3 详情页与 Canvas 海报工坊（已实现 + v2.0 增强）
- 详情页展示轮播大图、四维风味雷达图、橡皮章、标签与正文；v2.0 若该记录关联了 `shopAddress`，详情页直接展示地址并支持 **一键复制店名/地址** 与 **一键导航**。
- 纯本地 Canvas 2D 渲染 3 套 2x 高清打卡海报：**花束手账（3:4）**、**日式面馆小票**、**极简拍立得（9:16）**，支持 iOS 原生分享面板存相册及长按保存。

### 3.4 「清单」与「我的」（由原「小馆」拆分优化）
- **清单 Tab**：集中承接「想吃清单（Wish List）」与「私藏红黑榜」。v2.0 想吃清单新增 `address` / `tel` 字段展示，支持在想吃清单里直接 **一键复制地址**、**一键导航** 或 **「我吃到了！去打分 →」**。
- **我的 Tab**：集中承接吃面报告、口味 DNA 分布、8 枚成就印章墙、Cloudflare 云端账号同步管理、JSON 导入导出备份与纸围裙彩蛋开关。

---

### 3.5 「附近找面」— 腾讯位置服务探店模块（v2.0 核心新增）

> [!NOTE]
> **关于「评价评分」数据源的透明设计**：经实测，腾讯位置服务标准 WebService API（`search` / `explore` / `detail`）返回精准的店名、地址、直线距离 `_distance`、电话、分类与 GCJ-02 坐标，**不直接返回第三方点评平台（大众点评/美团）的星级评论**。因此本模块采用 **「自有面账评分 + 匿名面友口碑 + 外部平台快捷复制/导航」** 的实用闭环设计。

#### 3.5.1 三层定位与商圈切换（零白屏兜底）
1. **顶部当前位置条**：显示当前温柔地标文案（如 `📍 东城区 · 东华门街道附近`）与右侧 `重新定位` / `换商圈` 按钮。
2. **定位优先级**：
   - **第 1 层（精准 GPS）**：调用 iOS Safari `navigator.geolocation.getCurrentPosition` 获取 WGS-84 经纬度 → 后端通过腾讯 `/ws/coord/v1/translate`（或精确数学纠偏算法）转为 **GCJ-02 火星坐标**（消除国内 300–700 米偏移），再用 `/ws/geocoder/v1/` 解析当前街道/地标名。
   - **第 2 层（IP 粗定位兜底）**：若用户拒绝 GPS 授权、iOS 定位超时或在桌面浏览器打开，自动调用 `/api/places/regeo`（内部走腾讯 `/ws/location/v1/ip`）定位到当前城市，同时在顶部展示温柔提示条「开启精准定位可按步行距离排序」。
   - **第 3 层（手动搜城市 / 商圈）**：点击位置栏弹出搜索抽屉，支持输入任意地点/地铁站/商圈（如「静安寺」「三里屯」「西湖湖滨」），通过 `/api/places/geocode` 解析坐标并搜索该目标地周边的面馆与餐馆，方便周末提前做攻略！

#### 3.5.2 周边面馆 & 餐馆搜索与筛选
1. **顶部搜索框**：支持自由搜索任意关键词（如 `豚骨拉面`、`牛肉面`、`意面`、`炒面`、`川菜`、`火锅`），回车或点击搜索即实时调用腾讯 `/ws/place/v1/search`。
2. **一键风味快捷胶囊**（横向滑动）：
   - `附近面馆`（默认，关键词 `面`，过滤 `category=美食`）
   - `日式拉面`（关键词 `拉面`）
   - `中式面食`（关键词 `面馆`）
   - `拌面炒面`（关键词 `拌面`）
   - `意面`（关键词 `意面`）
   - `乌冬荞麦`（关键词 `乌冬`）
   - `米线粉类`（关键词 `米线`）
   - `全部餐馆`（不限面食，调用腾讯 `/ws/place/v1/explore` 检索附近所有高关联美食餐馆）
3. **搜索半径与排序**：
   - 半径切换：`500m` / `1km` / `2km（默认）` / `5km`
   - 排序切换：`距离最近`（默认，按腾讯 `_distance` 升序）/ `面友高分优先`（优先把有高分打卡记录的宝藏店排到前面）
   - 支持底部 **「加载更多附近好店」** 分页（每页 15 家）。

#### 3.5.3 店铺列表卡片设计（手账风 + 高效工具）
每张附近店铺卡片呈现清晰的两层结构：
- **信息区**：
  - 店名（衬线加粗，支持点击进入店铺评价详情抽屉）
  - 距离徽章（`<1000m` 显示 `540m`，`≥1000m` 显示 `1.4km`）+ 腾讯美食细分标签（如 `小吃快餐`、`日本菜`）
  - 详细地址（清晰单行/两行展示）与电话（若有）
  - **评分与口碑条**：
    - 若当前用户打过分：高亮显示 **「我评 4.5 分 · 必二刷」** 暖橘徽章；
    - 若全站有面友公开评价：显示手绘面碗均分（如 `4.6 分 · 12 位面友评价`）+ 最多 2 个高频标签（如 `#溏心蛋绝了` `#一人食友好`）；
    - 若尚无评分：显示柔和灰文案「暂无面友评分 · 快来抢先试吃」。
- **底部一键操作栏（核心痛点直击）**：
  - 📋 **复制店名**（1 键复制纯店名）
  - 📍 **复制地址**（1 键复制完整地址）
  - 💬 **复制约饭信息**（一键复制 `店名｜详细地址` 组合文本，直接粘微信发闺蜜/对象！）
  - 🍜 **去打分**（直接唤起「记一碗」并预填该店信息）

#### 3.5.4 店铺详情 & 评价评分抽屉（点开卡片）
点击任意附近店铺卡片，从底部滑出温暖纸感的 **「店铺探店档案」** 抽屉：
1. **店铺名片卡**：完整店名、距离、分类、完整地址、营业电话（支持点击 `tel:` 一键拨打）。
2. **一键复制 & 外部跳转快捷区**：
   - `复制店名` / `复制地址` / `复制「店名 + 地址」`（iOS Safari 兼容 `navigator.clipboard.writeText` + 隐藏 `<textarea>` 兜底，复制后弹出温柔 Toast「已复制店名与地址，快发给饭搭子吧！」）
   - **一键地图导航**（底部小菜单可选）：
     - Apple 地图（`https://maps.apple.com/?q=店名&ll=wgsLat,wgsLng`）
     - 高德地图（`https://uri.amap.com/marker?position=gcjLng,gcjLat&name=店名`）
     - 腾讯地图（`https://apis.map.qq.com/uri/v1/marker?marker=coord:gcjLat,gcjLng;title:店名;addr:地址&referer=men-note`）
   - `加入想吃清单`（若已在清单中显示「已在想吃清单 ✓」）
   - `我吃过 · 记一碗打分`（主 CTA 按钮）
3. **面友评分与评价区**：
   - 展示该店综合均分（手绘面碗 + 大数字）、总评价人数、四维风味平均条形图（面条/汤酱/配菜/氛围）、热门风味标签云；
   - **评价列表**：优先置顶「我的打卡记录」（点击可直接进手账详情/生成海报），下方按时间倒序展示其他面友公开分享的匿名短评（脱敏昵称、吃过的面名、总分、二刷意愿、印章、标签、碎碎念与日期）。

### 3.6 站内交互地图与多模式路线规划（v3.2 新增）

1. **「附近找面」列表 / 地图双视图切换**：
   - 在附近页结果统计栏右侧提供 `列表 | 地图` 分段切换开关；切入地图模式时直接复用当前已检索出的面馆列表（**零额外 POI 搜索配额消耗**）。
   - 采用高德 JS API 2.0 内置 **马卡龙暖色调底图（`amap://styles/macaron`）**，渲染绿色「我的位置」圆点与手账风面碗评分气泡标点（`🍜 4.6★`）；点选标点自动高亮并在地图下方展示迷你门店卡片（支持左右切店、一键「怎么过去」、进详情或去打分）。
2. **门店详情页内嵌「怎么过去 · 地图与路线」**：
   - 无论从「附近列表」「附近地图」还是「AI 选面结果」点开门店详情，均内置 **步行 / 骑行 / 公交地铁 / 驾车** 4 种出行方式切换栏（距离 > 1.8km 默认公交地铁，其余默认步行）。
   - 按需请求 `/api/places/route` 并绘制真实路径折线（步行暖橘虚线、公交地铁抹茶绿实线、骑行暖琥珀实线、驾车深橘实线），同时展示预计耗时、距离、公交参考票价、地铁上下车站与出入口信息、可折叠逐段中文走法指引；底部保留一键跳转苹果/高德/腾讯地图开启实时语音导航。
   - 当用户选择公交地铁但目的地很近无需换乘时，自动温和降级展示步行路线并给出暖心提示。
3. **地图安全代理与配额保护**：
   - 高德 Web 端安全密钥 `AMAP_JS_SECURITY_CODE` 仅存于 Cloudflare Worker Secret / 容器环境变量，前端启动高德 SDK 前配置 `window._AMapSecurityConfig = { serviceHost: origin + '/_AMapService' }`，由同源服务端 `/_AMapService/*` 安全补全 `jscode` 转发至高德官方域名，并加入 Workbox `navigateFallbackDenylist` 防止 PWA Service Worker 拦截。
   - 同一路线在前端内存缓存 10 分钟、Worker 边缘缓存 5 分钟，避免反复切换出行方式浪费额度。

<table>
  <tr>
    <td align="center" width="50%">
      <img src="screenshots/07-nearby-map.png" alt="附近地图找店模式" width="235" /><br/>
      <sub><b>附近地图找店</b> · 马卡龙底图 + 面碗气泡标点 + 底部迷你门店卡</sub>
    </td>
    <td align="center" width="50%">
      <img src="screenshots/08-place-route.png" alt="门店站内多模式路线规划" width="235" /><br/>
      <sub><b>站内怎么过去</b> · 4 模式切换 + 步行虚线轨迹 + 逐段中文指引</sub>
    </td>
  </tr>
</table>

---

## 4. 视觉与交互设计规范

- **沿用 v1.0 暖纸手账设计系统**：底色 `#FAF6F0`、卡片 `#FFFDF9`、描边 `#EAE0D2`、溏心蛋暖橘 `#E47D55`、玉子黄 `#F2C166`、抹茶青 `#7F9E82`、鸣门卷粉 `#D98892`、深焙咖啡棕文字 `#3B2F2A`。
- **零外部字体阻塞（iOS 原生高清字体栈）**：已移除 Google Fonts 外链，完全采用 `Hiragino Mincho ProN` / `Songti SC` / `Hiragino Maru Gothic ProN` / `PingFang SC`，保证国内网络与离线状态下首屏零阻塞秒开。
- **复制与定位反馈**：复制按钮点击后短暂变为绿色 `✓ 已复制`（1.5 秒复原）并伴随轻量底部提示，定位加载中展示温暖骨架卡片而非生硬转圈。

---

## 5. Cloudflare 主开发技术架构与安全方案（v2.0）

### 5.1 架构总览（Cloudflare Workers + D1 + 腾讯 LBS 后端代理）

```mermaid
flowchart TD
    Client["iPhone Safari PWA（前端 React 19 + IndexedDB）"]
    Worker["Cloudflare Worker（Hono API + 静态资源托管）"]
    Secret["Cloudflare Secret: TENCENT_LBS_KEY"]
    Cache["Cloudflare Edge Cache（POI 5分钟网格缓存）"]
    Tencent["腾讯位置服务 apis.map.qq.com"]
    D1["Cloudflare D1（用户 / 手账 / 清单 / 照片 / 店铺评价聚合）"]

    Client <-->|"HTTPS 同源 /api/places/* & /api/sync"| Worker
    Secret -.安全注入，绝不暴露前端与Git.-> Worker
    Worker <--> Cache
    Worker <-->|"coord/translate · place/search · place/explore · geocoder · location/ip"| Tencent
    Worker <--> D1
```

### 5.2 API Key 安全管理规范（必须遵守）
> [!CAUTION]
> GitHub 仓库 `wjyzhixing/men-note` 为公开仓库，**严禁将腾讯位置服务 API Key 写入任何前端代码、`wrangler.toml` 或提交到 Git**！

1. **Cloudflare 线上环境**：通过 `npx wrangler secret put TENCENT_LBS_KEY` 加密写入 Cloudflare Worker Secret，由 `c.env.TENCENT_LBS_KEY` 仅在服务端读取。
2. **本地开发调试**：写入 `men-note/.dev.vars`（`TENCENT_LBS_KEY=...`，已被 `.gitignore` 忽略，永不进仓库）。
3. **Node / Sealos 容器环境**：通过容器环境变量 `TENCENT_LBS_KEY` 注入，保持双端后端代码 100% 同构可用。
4. **配额保护**：
   - 前端搜索输入防抖（400ms）；
   - Worker 层对周边查询按 `100m 地理网格 + keyword + radius + page` 做 **5 分钟边缘缓存**，避免重复刷新浪费腾讯免费额度；
   - WGS-84 → GCJ-02 转换可在 Worker 本地用高精度标准纠偏公式直接 0ms 完成（无需额外消耗一次腾讯 `coord/v1/translate` 配额！），仅把额度花在真正需要的 POI 检索与逆地址解析上。

### 5.3 新增后端接口设计（`/api/places/*`）

| 方法与路径 | 说明 | 核心参数与返回 |
| :--- | :--- | :--- |
| `GET /api/places/regeo` | 坐标逆解析 / IP 兜底定位 | `?lat=&lng=&coordType=wgs84\|gcj02`；未传坐标时自动按客户端 IP 调用腾讯 `location/v1/ip`，返回 `{ lat, lng, city, district, landmark, source }`（坐标统一返回 GCJ-02） |
| `GET /api/places/geocode` | 手动商圈/地名转坐标 | `?address=静安寺&region=上海` → 返回 `{ lat, lng, title, city, district }` |
| `GET /api/places/nearby` | 搜索附近面馆/餐馆 + 聚合评分 | `?lat=&lng=&coordType=gcj02&keyword=面&mode=noodle\|all&radius=2000&page=1&pageSize=15`；携带可选 `Authorization` 头时会同时返回每家店的 `myStats` 与全站 `communityStats` |
| `GET /api/places/:poiId/reviews` | 查询单店聚合评分与面友评价列表 | `?shopName=`（兼容按店名回退匹配老记录）；返回 `{ summary, myEntries, publicReviews }` |
| `POST /api/places/amap-enrich` | 高德超时静默补全 | 传入当前页门店摘要列表，在独立请求中静默回填高德评分、人均、营业时间与实拍图 |
| `GET /api/places/route` | 多模式站内路线规划（v3.2） | `?fromLat=&fromLng=&toLat=&toLng=&mode=walking\|bicycling\|transit\|driving&city=`；腾讯主通道 + 高德自动兜底 + 5 分钟缓存，返回 `{ distance, durationMin, fareYuan, summary, steps, segments }` |
| `GET /api/config/map` | 前端地图运行时安全配置（v3.2） | 返回 `{ mapEnabled, amapJsKey, serviceHostPath }`，不包含任何安全密钥 |
| `ALL /_AMapService/*` | 高德 JS API 2.0 安全代理（v3.2） | 白名单转发 `/v4/map/styles`（至 `webapi.amap.com`）与 `/v3|/v4|/v5|/service/*`（至 `restapi.amap.com`），仅在服务端注入 `jscode` |
| `POST /api/ai/recommend` | AI 选面小助手 SSE 流式接口（v3.0–3.1） | 4 阶段确定性 Workflow + 实时天气 + 并发 Tools，详见 [AI_RECOMMEND_DESIGN.md](./AI_RECOMMEND_DESIGN.md) |

---

## 6. 数据模型扩展（v2.0 迁移 `0002_places_and_reviews.sql`）

### 6.1 前端 TypeScript 模型增量
```ts
interface NearbyPlace {
  id: string;                   // 腾讯 POI ID
  title: string;                // 店名
  address: string;              // 详细地址
  tel?: string;                 // 联系电话
  category: string;             // 腾讯分类（如 美食:小吃快餐）
  distance: number;             // 直线距离（米）
  location: { lat: number; lng: number }; // GCJ-02 坐标
  district?: string;
  city?: string;
  myStats?: {
    count: number;
    avgScore: number;
    latestScore: number;
    revisit: 'must' | 'maybe' | 'no';
  };
  communityStats: {
    reviewCount: number;
    avgScore: number | null;
    topTags: string[];
  };
}

// NoodleEntry 增量字段（全部可选，100% 向后兼容 v1.x 数据）
interface NoodleEntryLocationPatch {
  poiId?: string;               // 关联的腾讯 POI ID
  shopAddress?: string;         // 店铺详细地址
  shopLat?: number;             // GCJ-02 纬度
  shopLng?: number;             // GCJ-02 经度
  isPublicReview?: boolean;     // 是否匿名公开供附近面友查看（默认 true）
}

// WishItem 增量字段
interface WishItemLocationPatch {
  poiId?: string;
  address?: string;
  tel?: string;
  lat?: number;
  lng?: number;
}
```

### 6.2 Cloudflare D1 增量迁移脚本（`worker/migrations/0002_places_and_reviews.sql`）
```sql
ALTER TABLE entries ADD COLUMN poi_id TEXT;
ALTER TABLE entries ADD COLUMN shop_address TEXT;
ALTER TABLE entries ADD COLUMN shop_lat REAL;
ALTER TABLE entries ADD COLUMN shop_lng REAL;
ALTER TABLE entries ADD COLUMN is_public_review INTEGER NOT NULL DEFAULT 1;

CREATE INDEX IF NOT EXISTS idx_entries_poi
  ON entries(poi_id, is_public_review, deleted_at);

ALTER TABLE wishes ADD COLUMN poi_id TEXT;
ALTER TABLE wishes ADD COLUMN address TEXT;
ALTER TABLE wishes ADD COLUMN tel TEXT;
ALTER TABLE wishes ADD COLUMN lat REAL;
ALTER TABLE wishes ADD COLUMN lng REAL;
```

---

## 7. v2.0 实施与验收计划

1. **Phase 1 — 数据库迁移与密钥安全配置**：编写 `0002_places_and_reviews.sql` 并同步兼容 Node SQLite 启动迁移；配置 Cloudflare Worker Secret `TENCENT_LBS_KEY` 与本地 `.dev.vars`。
2. **Phase 2 — 腾讯 LBS 后端代理与评分聚合 API**：在 Cloudflare Worker（及同构 Node 后端）实现 WGS-84→GCJ-02 纠偏、`/api/places/regeo`、`/api/places/geocode`、`/api/places/nearby`（含 5 分钟缓存 + D1 双轨评分聚合）及 `/api/places/:poiId/reviews`，并更新 `/api/sync` 透传新字段。
3. **Phase 3 — 前端「附近」页面与店铺评价抽屉**：升级 5 栏对称底部导航，实现三层定位兜底、商圈切换、面馆/餐馆风味胶囊、距离排序、一键复制店名/地址/约饭组合文案、一键地图导航、店铺评价详情抽屉。
4. **Phase 4 — 记一碗 / 详情页 / 想吃清单全链路联动**：接入「选附近面馆」快捷填店、匿名公开评价开关、详情页与清单地址一键复制及导航，以及打分后自动刷新店铺口碑。
5. **Phase 5 — Cloudflare 线上部署与真机视口验收**：远程执行 D1 `0002` 迁移、`wrangler deploy` 上线，并在 390×844 移动端视口实测定位搜索、评价聚合、一键复制与无 Key 泄露检查。
