<div align="center">

<img src="public/favicon.svg" width="96" height="96" alt="麺と私 · 吃面手账 Logo" />

# 麺と私 · 吃面手账（MenNote · v4.1.4）

**把热气腾腾的每一碗，写进生活里。**

灵感来自电影《花束般的恋爱》中八谷绢的个人拉面博客《麺と女子大生》——<br/>
一款温柔可爱的日系手账风 iOS PWA 个人面食打分与探店记录本，集 **画一碗面首页插画封面（F9 · 图生图） · 我的面食世界（口味画像与忌口 · 面友约饭与免登录限时投票 · 城市吃面护照） · 时光手账（吃面面历 / 月报 / 年报 / 隐私优先本地海报） · 30 秒手动快记与单图授权 AI 拍照识面 · 我的吃面足迹地图与手绘示意海报 · 保留收藏理由的智能想吃清单 · 老店复吃档案 · 默认私密手账与多账号隔离 · Sync v2 冲突保护 · 完整离线 ZIP 归档 · 站内路线与 AI 严格条件选面** 于一体。

<p>
  <img src="https://img.shields.io/badge/Version-v4.1.4-E47D55?style=flat-square" alt="Version v4.1.4" />
  <img src="https://img.shields.io/badge/React-19%20%2B%20TS-3B2F2A?style=flat-square&logo=react&logoColor=white" alt="React 19" />
  <img src="https://img.shields.io/badge/v4.1-F9%20Cover%20Art%20%2B%20Meetup%20Fix-4E7552?style=flat-square" alt="v4.1 F9 Cover Art + Meetup Fix" />
  <img src="https://img.shields.io/badge/Privacy-Default%20Private%20%2B%20Sync%20v2-C65B32?style=flat-square" alt="Privacy + Sync v2" />
  <img src="https://img.shields.io/badge/Backup-Offline%20ZIP%20%2B%20SHA256-E2AC44?style=flat-square" alt="Offline ZIP Backup" />
  <img src="https://img.shields.io/badge/Cloud-Cloudflare%20D1%20%7C%20Sealos-D98892?style=flat-square" alt="Cloudflare | Sealos" />
</p>

<p>
  <a href="https://noodle.whmjack.cc.cd"><strong>☁️ 线上体验（Cloudflare 主站）</strong></a>
  &nbsp;·&nbsp;
  <a href="https://vstanvxhhpvq.sealoshzh.site"><strong>🍜 国内直连（Sealos）</strong></a>
  &nbsp;·&nbsp;
  <a href="docs/MenNote-README.pdf"><strong>📕 PDF 版说明书</strong></a>
</p>

<p>
  <a href="docs/PRD.md">📄 产品文档 (PRD)</a>
  &nbsp;·&nbsp;
  <a href="docs/AI_RECOMMEND_DESIGN.md">✨ AI 选面设计文档 (v3.0)</a>
  &nbsp;·&nbsp;
  <a href="DEPLOY_CLOUDFLARE.md">☁️ Cloudflare 部署</a>
  &nbsp;·&nbsp;
  <a href="DEPLOY_CHINA.md">🇨🇳 国内直连部署</a>
  &nbsp;·&nbsp;
  <a href="docs/DB_OPS.md">🛠️ 数据库运维手册</a>
</p>

</div>

---

## 📸 界面一览（v4.1 · iPhone 390×844 实机视口）

<table>
  <tr>
    <td align="center" width="25%">
      <img src="docs/screenshots/29-cover-consent.png" alt="插画封面授权与裁剪（v4.1）" width="195" /><br/>
      <sub><b>插画封面授权 (v4.1)</b> · 独立授权 · EXIF 清理 · 裁剪预设</sub>
    </td>
    <td align="center" width="25%">
      <img src="docs/screenshots/30-cover-result.png" alt="插画对比与双画幅裁切预览（v4.1）" width="195" /><br/>
      <sub><b>对比与裁切预览 (v4.1)</b> · 16:11 / 1:1 实卡预览 · 碗沿完整</sub>
    </td>
    <td align="center" width="25%">
      <img src="docs/screenshots/31-cover-home-journal.png" alt="首页手账流插画封面（v4.1）" width="195" /><br/>
      <sub><b>手账流插画封面 (v4.1)</b> · 无滤镜无序号 · 点详情看原图</sub>
    </td>
    <td align="center" width="25%">
      <img src="docs/screenshots/32-cover-home-polaroid.png" alt="首页拍立得插画封面（v4.1）" width="195" /><br/>
      <sub><b>拍立得插画封面 (v4.1)</b> · 保留评分印章 · 一键恢复实拍</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="25%">
      <img src="docs/screenshots/25-taste-profile.png" alt="口味画像与忌口（v4.0）" width="195" /><br/>
      <sub><b>口味画像与忌口 (v4.0)</b> · 近 90 天可解释洞察 · 严格红线</sub>
    </td>
    <td align="center" width="25%">
      <img src="docs/screenshots/26-meetup-vote.png" alt="面友约饭与限时投票（v4.0）" width="195" /><br/>
      <sub><b>面友约饭投票 (v4.0)</b> · 免登录匿名投票 · 聚合票数</sub>
    </td>
    <td align="center" width="25%">
      <img src="docs/screenshots/27-noodle-passport.png" alt="城市吃面护照（v4.0）" width="195" /><br/>
      <sub><b>城市吃面护照 (v4.0)</b> · 手绘橡皮章 · 可追溯首达手账</sub>
    </td>
    <td align="center" width="25%">
      <img src="docs/screenshots/28-passport-poster.png" alt="吃面护照隐私海报（v4.0）" width="195" /><br/>
      <sub><b>吃面护照海报 (v4.0)</b> · 仅含自选城市与印章 · 零地址</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="25%">
      <img src="docs/screenshots/20-time-calendar.png" alt="吃面面历（v3.7）" width="195" /><br/>
      <sub><b>吃面面历 (v3.7)</b> · 周一起始 · 封面缩略图 · 多碗角标与补记</sub>
    </td>
    <td align="center" width="25%">
      <img src="docs/screenshots/21-monthly-report.png" alt="月度报告（v3.7）" width="195" /><br/>
      <sub><b>月度报告 (v3.7)</b> · 01–06 章节 · 截至今天 · 挑封面回看</sub>
    </td>
    <td align="center" width="25%">
      <img src="docs/screenshots/22-annual-report.png" alt="年度回忆（v3.7）" width="195" /><br/>
      <sub><b>年度回忆 (v3.7)</b> · 12 月柱图 · 分母评分 · 年度面单</sub>
    </td>
    <td align="center" width="25%">
      <img src="docs/screenshots/23-report-poster-studio.png" alt="报告分享工坊 3:4（v3.7）" width="195" /><br/>
      <sub><b>报告分享工坊 (v3.7)</b> · 月度 3:4 邮票手账 · 隐私自选</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="25%">
      <img src="docs/screenshots/09-entry-private.png" alt="30 秒手动快记与 EXIF 补记（v3.6）" width="195" /><br/>
      <sub><b>随手记面快记流 (v3.6)</b> · 选图后识面 · EXIF 补记 · 未评分初态</sub>
    </td>
    <td align="center" width="25%">
      <img src="docs/screenshots/17-vision-consent.png" alt="单图授权 AI 拍照识面确认（v3.6）" width="195" /><br/>
      <sub><b>单图脱敏授权识面 (v3.6)</b> · N 选 1 裁剪 · 透明处理说明</sub>
    </td>
    <td align="center" width="25%">
      <img src="docs/screenshots/18-vision-result.png" alt="AI 识面逐项核对与改名保护（v3.6）" width="195" /><br/>
      <sub><b>识面逐项核对 (v3.6)</b> · 保留我的/采用建议 · 可见配料分离</sub>
    </td>
    <td align="center" width="25%">
      <img src="docs/screenshots/19-note-polish.png" alt="碎碎念原文对比润色（v3.6）" width="195" /><br/>
      <sub><b>碎碎念对比润色 (v3.6)</b> · 仅顺畅原句 · 一键采用或撤销</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="25%">
      <img src="docs/screenshots/13-footprint-map.png" alt="我的吃面足迹地图（v3.5）" width="195" /><br/>
      <sub><b>我的吃面足迹 (v3.5)</b> · 6 态筛选 · 视野统计 · 待补位置</sub>
    </td>
    <td align="center" width="25%">
      <img src="docs/screenshots/14-footprint-poster.png" alt="足迹手绘示意海报（v3.5）" width="195" /><br/>
      <sub><b>足迹手绘海报 (v3.5)</b> · 位置示意 · 隐去门牌与避雷店</sub>
    </td>
    <td align="center" width="25%">
      <img src="docs/screenshots/15-smart-wish.png" alt="智能想吃清单（v3.5）" width="195" /><br/>
      <sub><b>智能想吃清单 (v3.5)</b> · 推荐理由分栏 · 按店归组筛选</sub>
    </td>
    <td align="center" width="25%">
      <img src="docs/screenshots/16-shop-archive.png" alt="老店复吃档案（v3.5）" width="195" /><br/>
      <sub><b>老店复吃档案 (v3.5)</b> · 到店日数 · 同款比价 · 照上次点</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="25%">
      <img src="docs/screenshots/02-nearby.png" alt="附近找面与附近想吃提醒（v3.5）" width="195" /><br/>
      <sub><b>附近找面 (v3.5)</b> · 顶部分段切换 + 附近想吃横条提醒</sub>
    </td>
    <td align="center" width="25%">
      <img src="docs/screenshots/01-home.png" alt="日系暖纸手账首页（v3.4）" width="195" /><br/>
      <sub><b>面账首页 (v3.4)</b> · 示例隔离计 0 碗 · 真实同步态</sub>
    </td>
    <td align="center" width="25%">
      <img src="docs/screenshots/06-pavilion-stats.png" alt="我的面食世界与成就印章墙（v4.0）" width="195" /><br/>
      <sub><b>我的面食小馆 (v4.0)</b> · 我的面食世界 · 吃面护照 · 8 枚成就</sub>
    </td>
    <td align="center" width="25%">
      <img src="docs/screenshots/05-poster-journal.png" alt="花束手账打卡海报" width="195" /><br/>
      <sub><b>打卡海报工坊</b> · 花束手账 3:4 2x 高清 Canvas 海报</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="25%">
      <img src="docs/screenshots/07-nearby-map.png" alt="附近地图找店" width="195" /><br/>
      <sub><b>附近地图找店</b> · 马卡龙底图 + 面碗气泡标点</sub>
    </td>
    <td align="center" width="25%">
      <img src="docs/screenshots/03-place-detail.png" alt="门店探店档案" width="195" /><br/>
      <sub><b>门店探店档案</b> · 双平台口碑对照 + 直达点评/小红书</sub>
    </td>
    <td align="center" width="25%">
      <img src="docs/screenshots/08-place-route.png" alt="站内多模式路线规划与到达提醒（v3.4）" width="195" /><br/>
      <sub><b>站内路线与到达提醒 (v3.4)</b> · 4 模式折线 + 预计到店打烊提示</sub>
    </td>
    <td align="center" width="25%">
      <img src="docs/screenshots/04-ai-sommelier.png" alt="AI 严格条件选面（v3.4）" width="195" /><br/>
      <sub><b>AI 严格条件选面 (v3.4)</b> · 必选/优先条件 + 核验/待确认分组</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="25%">
      <img src="docs/screenshots/10-backup-zip.png" alt="离线完整 ZIP 备份与预演恢复（v3.4）" width="195" /><br/>
      <sub><b>离线完整 ZIP 备份 (v3.4)</b> · SHA-256 打包照片 + 差异预演</sub>
    </td>
    <td align="center" width="25%">
      <img src="docs/screenshots/11-trash-bin.png" alt="30 天回收站（v3.4）" width="195" /><br/>
      <sub><b>30 天回收站 (v3.4)</b> · 误删撤销 · 恢复默认私密</sub>
    </td>
    <td align="center" width="25%">
      <img src="docs/screenshots/12-privacy-hub.png" alt="隐私与已发布管理（v3.4）" width="195" /><br/>
      <sub><b>隐私与已发布管理 (v3.4)</b> · 公开快照清单 · 随时撤回</sub>
    </td>
    <td align="center" width="25%">
      <img src="docs/screenshots/24-annual-poster-9x16.png" alt="年度回忆海报 9:16（v3.7）" width="195" /><br/>
      <sub><b>年度海报 9:16 (v3.7)</b> · 4 页逐页导出 · 脉络与瞬间</sub>
    </td>
  </tr>
</table>

---

## ✨ 核心特性（v1.0 → v4.1.4 演进全览）

| 模块 | 版本 | 亮点细节 |
| :--- | :--- | :--- |
| **画一碗面 · 首页插画封面（F9）+ 约饭修复** | `v4.1` | **图生图直出示例手账风格封面**：新建/编辑表单压缩完照片后，在「帮我认面」旁提供独立入口「生成插画封面」（绝不自动调用）；独立授权键 `men-note:cover-art-consent:v1` 按网关域名隔离，支持多图任选参考（不改相册顺序）、EXIF/GPS 清理与裁剪预设、90 秒非阻塞等待（可收起/取消/过期丢弃）；结果页提供并排/单图对比及 **手账流 16:11 与拍立得 1:1 真实卡片裁切预览**，重画前弹出额度提醒；首页双视图优先渲染插画（**不叠胶片滤镜与 `1/N` 角标**），失败按 `coverArt → photos[0] → 无图样式` 逐级回退，详情页完整保留实拍 `photos[]`，编辑时可一键「恢复实拍封面」；新增私密列 `cover_art`/`cover_art_source`/`cover_mode`（`0007_v41_cover_art.sql`）、双端 `POST /api/ai/cover-image`（`multipart/form-data` 调 `/images/edits`，**严禁回退 `/images/generations` 与自动重试**、魔数尺寸校验、脱敏日志）、Sync v2 私有上传与 ZIP 备份往返；实测「卤肉老卤面」调优提示词后碗径收敛至 60–61%，`16:11`/`1:1` 均完整保留碗沿，零虚构配料；同步修复 `EntryFormSheet` 与 `EntryDetailView` 层级遮挡 Bug 及 `v4.1.1` 约饭邀请/投票问题（**89 项自动化测试全通**） |
| **我的面食世界（口味画像与忌口 / 面友约饭投票 / 城市吃面护照）** | `v4.0` | **F6 口味画像与忌口（AC22）**：近 90 天滚动窗口可解释洞察（满 5 碗冷启动、单组 ≥3 样本，不从品类/晴天过度推断），支持点击「看这 N 碗」回看原手账、隐藏/恢复单条推断与独立「清除推断 / 重置长期偏好」；显式长期红线（不吃辣、常忌食材、常避开品牌/分店）接入 AI 选面，遇冲突主动询问「保留限制 / 仅这次放宽（不改长期设置）」；全局「关闭历史个性化」与单次「本次不用历史偏好」在 Worker D1 与 Node 双端强制跳过历史读取，支持可选云端同步 `/api/preferences/taste`；**F7 面友约饭与限时投票（AC23）**：登录从想吃/吃过/附近挑 2～5 家生成仅含公开字段的卡片预览（绝不含私密手账/推荐理由/备注），截止时间取 `min(createdAt+24h, mealAt-15m)` 且距开饭 ≤15 分钟引导「复制约饭」，首票自动锁定候选与时间；好友凭链接免登录单浏览器匿名投票与改票去重，仅展示聚合票数无选民名单，支持平票/零票定店、定店后独立地图导航与各自私密「记一碗」、发起人随时撤销与饭后 24h 自动失效清理，并内置 `MEETUP_ENABLED` 独立门控；**F8 城市吃面护照（AC24）**：从「我的」进入并完整保留原有 8 枚成就，分「去过的城市 / 尝过的流派 / 常去的小店」三栏手绘橡皮章，可追溯首次达成日期与全部依据手账（`上海本帮面` 需显式流派、`拉面研究员` 按细分风格去重、`深夜食堂` 严格 `[22:00, 04:00)` 明确时刻、自煮不计城市/小店、`老地方` 按唯一到店日去重），支持「去补资料」快捷回填、删改恢复动态重算且恢复不重复庆祝，内置纯本地隐私优先 Canvas 护照海报仅输出用户自选城市与印章；**双端新增纯增量迁移 `0006_v40_world.sql` 与 68 项 Vitest 自动化测试全通** |
| **时光手账（吃面面历 / 月报 / 年报 / 隐私优先本地海报）** | `v3.7` | **F5 吃面面历**：面账页视图下拉升级为「手账流 / 拍立得 / 面历」并在「我的」新增「时光手账 · 吃面报告」入口；周一起始 7 列月历（当天最近有图封面/手绘面碗、离线缺图占位、多碗角标、今天描边、选中态、年月快跳），继承首页搜索与分类筛选并保持月报完整周期；点击日期展开按 `eatenTime` 排序的当日列表可回看原文，过去空白日一键「补记这一天」自动带入日期（独立 `date:YYYY-MM-DD` 草稿键），未来日期禁止生成已吃记录；已结束月份自动展示一次可关闭的回顾卡；**月度报告与年度回忆（AC20）**：按 01 封面 / 02 探店（全历史首次到店、同分与常去并列、未知城市不凑数）/ 03 味道（年报 12 月柱图、可展开数据表、年度面单、各品类显式分母均分）/ 04 花费（整数分求和、明确 `¥0` 计入覆盖率、全缺自动隐藏）/ 05 陪伴与时段（仅统计显式字段与 `eatenTime`，绝不把夜间补记误判为夜宵，含年报四季拼图）/ 06 留给自己的话（手选最想再看 1 篇 / 3 个年度瞬间 + 来年想吃的面，默认不摘录原始日记）呈现；支持跨年与闰日 `2024-02-29`、删改恢复自动重算与删封面提醒、单碗回忆模式；**报告分享工坊（AC21）**：纯本地 Canvas 渲染 **月度手账 3:4**（暖纸月刊 / 邮票手账）与 **年度回忆 9:16**（手账杂志 / 极简留白，4 页可单页或逐页导出，单碗年报为 1 页），首次进入仅显示标题/计数/偏爱风味与插画，店名/金额/照片/手选附言均默认关闭并提供「全部隐藏」，地址、坐标、账号、同行人与原始日记永不写入海报；缺图提示替换或改插画，渲染失败自动降分辨率兜底，系统分享仅记录发起且取消保留预览；**零数据库迁移**：所有报表实时重建，偏好按 `spaceId` 隔离存于 Dexie `meta` 并随 `clearSpaceData` 清理 |
| **随手记面（30 秒手动快记 / 单图授权 AI 识面 / 多来源草稿 / 版本刷新升级）** | `v3.6–v3.6.1` | **F4 30 秒快记表单**：顶部固定栏单手即可保存并附重复提交锁，本地照片压缩显式进度条防静默丢图；首屏仅保留面名/品类（含「其他面食」，新建默认未选）/总分（新建默认未评，彻底避免默认 4.5 分污染真实偏好）及常去店快捷胶囊、价格、日期、复吃与私密「下次记得」；空店名统一显示「未标记门店」且不生成虚假分店；「展开精细记录」记住本机展开偏好（四维打分默认关闭，新增「面款与足迹」流派/风格/份量），保存即弹出 **`已收进手账 · [查看] / [补两句] / [做海报]`**；**单图授权 AI 拍照识面（AC18）**：本地选 1~4 张图零请求，点「帮我认面」弹出 `VisionPhotoSheet` 单选 1 张并可聚焦裁剪主碗，发送前展示脱敏副本（≤1200px、清除 EXIF/GPS）与透明处理说明；支持不阻塞收起继续填写、取消与 10 秒重试、切图/切账号丢弃旧响应；返回后逐项勾选采纳，用户改过面名自动提供「保留我的 / 采用建议」防覆盖，严格分离可见配料与主观口感词；服务端独立 `VISION_ENABLED` 开关、真实魔数/体积（≤2.5MB）校验、单并发锁与每日配额且零存图零日志；**EXIF 拍摄日补记 & 多来源草稿（AC19）**：压缩前解析 JPEG `DateTimeOriginal` 提示按拍摄日补记（绝不用 `file.lastModified`，历史照片不带实时天气），Dexie v6 `entryDrafts` 按 `spaceId::sourceKey` 隔离保存 `manual`/`wish`/`repeat`/`shop` 草稿，支持 `QuotaExceededError` 显式兜底；碎碎念新增可选「帮我润色」原文对比与一键撤销；**v3.6.1 版本检测与安全清缓存刷新**：在「我的 → 手账设置与隐私备份」新增 `版本检测与刷新升级` 卡片，支持通过不走缓存的 `/api/health` (`appVersion`) 与 Service Worker 实时比对当前/线上版本，一键激活等待中的 SW 并在离线守卫下仅清理静态资源与 CacheStorage（100% 保留 IndexedDB 本机手账与照片），解决手机 Safari/PWA 卡在旧缓存的问题 |
| **我的面馆地图（吃面足迹 / 智能想吃清单 / 老店复吃档案）** | `v3.5` | **F1 我的吃面足迹**：在「附近」顶栏新增 `附近找面 \| 我的足迹` 分段切换，聚合全量非自煮有效记录与待拔草心愿（按 `poiId` 严格区分同名不同分店），支持城市/月份（明确标注「本月」与「累计」）/6 态胶囊（`全部/想吃/吃过/必二刷/避雷/五星`，最近避雷覆盖历史五星角标）、缩放聚合标点、底部门店半屏卡左右切换、无 GPS 或离线自动降级列表、独立「待补位置」批量绑定与撤销、纯本地 Canvas **手绘足迹海报**（标注「位置示意」，默认隐藏门牌/定位/私人备注/避雷店且预览=导出）；**F2 智能想吃清单**：AI 卡片/门店详情/手动新增共用可编辑 `WishFormSheet`，自动带入建议点单与推荐理由（与用户备注分栏独立编辑），同店同款防重复提醒、同店不同款按店归组且地图仅占 1 点；「附近」半径内命中待拔草分店展示「附近/这个商圈有 N 家你想吃的店」快捷横条；打卡保存前提供「这次吃到了哪一碗」原子绑定（分别保留原想吃与实际点单），支持手动标已吃（不造虚构手账）、撤销关联不删手账及删/恢复手账的 `entry_removed` 生命周期；**F3 老店复吃档案**：从详情店名、足迹卡片、门店详情个人摘要与「常去面馆」进入「我在这家吃过」，按唯一日期统计到店日数（同日 2 碗计 1 到店日），支持「照上次点」精准预填、独立私人「下次记得」点单提醒（仅本人可见、打卡时浮现并可标「用过了」）、店内面单手动合并别名与撤销、≥2 条记录评分折线图及严格同规格涨跌价对比 |
| **可靠与安心（隐私边界 / 多账号隔离 / Sync v2 / 回收站 / 完整 ZIP / AI 严格条件与到达提醒）** | `v3.4` | **R1 隐私隔离**：新建手账默认「仅自己可见」，公开评价拆分为独立 `public_contributions` 快照（支持「仅贡献评分」与「140 字短评 + 最多 1 张独立公开副本图」+ 实时预览 + 随时/离线优先撤回 + 私密照片 Bearer 鉴权）；**R2 空间隔离**：IndexedDB 升级 Dexie v4 按 `origin::userId / guest` 物理隔离，支持游客→首登幂等选择性合并、退出保留锁定或清空缓存及跨标签页 `BroadcastChannel` 切换；**R3 Sync v2**：服务端单调 `change_seq`、`opId` 幂等、`baseVersion` 冲突弹窗三选一、`localRev` 防并发图传覆盖及 7 种真实同步态；**R4 示例隔离**：示例手账彻底退出计数/花费/红黑榜/同步与备份并支持「用它作模板」；**R5 30 天回收站**：软删除 + Toast 一键撤销 + 恢复默认私密 + 彻底删除防复活墓碑；**R6 离线完整 ZIP**：`fflate` + SHA-256 去重媒体打包、缺图预警、防篡改校验与导入前差异预演；**R7 严控 AI & 到达 ETA**：否定优先解析（「不吃辣」绝不误触发辣店）、硬/软条件拆分 `verified / pending` 分组、实测步行路线核验与单操作放宽建议，门店路线卡实时计算预计到达时间并提示临近打烊/午休/跨午夜 |
| **可选百度 LBS v3 多源口碑融合（按地区门控）** | `v3.3` | 接入 **百度地图 Place v3 周边搜索与单店补全**（融合百度评分、评论数、参考人均、营业时间与详情直达，Cloudflare Worker 与 Node/Sealos 双端对齐），并通过 `BAIDU_ENABLED=1` 环境变量门控开关实现按部署环境按需开启——海外 Cloudflare 节点默认静默关闭且页面不渲染百度模块，国内直连节点开启即可无感升级三源口碑对照 |
| **站内交互地图与多模式路线规划** | `v3.2` | 接入 **高德 JS API 2.0 马卡龙暖色调底图**（经 Worker `/_AMapService/*` 官方安全代理注入 `jscode`，安全密钥绝不暴露前端）；「附近找面」支持 **列表 / 地图双视图切换**（手账风面碗气泡标点 + 底部迷你店铺卡，零额外 POI 配额）；门店详情内嵌 **步行 / 骑行 / 公交地铁 / 驾车** 站内路线规划（腾讯主通道 + 高德兜底 + 边缘/前端双层缓存），直观呈现耗时、票价、地铁出入口、地图路径折线与逐段文字指引 |
| **实时天气融合 + 极速性能架构** | `v3.1` | AI 工作流新增 **高德实时天气工具**（30 分钟边缘缓存），结合当下阴晴冷暖动态推荐热汤面/凉拌面；启用 DeepSeek 低思考开销模式，SSE 全程缩短至 ~8.6s；「附近」与「AI 推荐」均支持 `sessionStorage` 切页零延迟恢复；前端 8 大重型模块 `React.lazy` 懒加载分包，主包由 556 KB 降至 282 KB，并配备暖纸风全局 `ErrorBoundary` |
| **AI 选面小助手（Workflow + Tools）** | `v3.0–3.1` | 说出当下心情、预算、人数或忌口，**4 阶段确定性工作流**实时 SSE 推送进度：先给温柔共情与面类建议，再并发调用 **个人手账口味 DNA（防连吃重复 + 自动剔除避雷黑名单 + 关联想吃清单）+ 高德实时天气 + 腾讯搜店 + 高德评分/营业状态 + 面友口碑**，零幻觉精选 3~5 家附近真店卡片；内置 **DeepSeek 主模型 + Cloudflare Workers AI（免费日额）+ 本地规则引擎** 三重高可用兜底，支持「换一批 / 更近点 / 预算更低」一键微调 |
| **附近面馆雷达（腾讯 + 高德双源融合）** | `v2.0–2.1` | 接入腾讯位置服务（GPS 定位与本地零配额 WGS-84→GCJ-02 纠偏 / IP 兜底 / 热门商圈切换）并并行融合高德 Web 服务 v5，直接展示 **高德 ★ 评分、人均消费、营业时间、招牌标签与门店实拍图**；采用 **JS `Promise.race` 1.3s 硬熔断 + 后台静默补全**，彻底消除跨境 20 秒长尾卡顿；支持 **一键复制店名 / 地址 / 复制约饭** 与苹果/高德/腾讯地图导航 |
| **多平台口碑与全网评价直达** | `v2.1` | 门店详情抽屉并排对照 **高德地图口碑** 与 **麺と私匿名面友评分**（含回头率、四维均分与高频标签），并提供一键直达 **大众点评 / 小红书 / 美团 / 高德详情页** 查看全网真实文字评价与晒图 |
| **可爱日系暖纸手账体验** | `v1.0–2.2` | 暖白纸感背景（`#FAF6F0`）+ 溏心蛋暖橘（`#E47D55`）配色；标题升级免费商用可爱圆润中文字体 **站酷快乐体（`HappyZcool-2016`）**（`unicode-range` 异步分包零阻塞 + Workbox 离线缓存）；配定制手绘 SVG 图标、和纸胶带、胶片轻滤镜与 **手账流 / 拍立得墙** 双视图切换 |
| **泛面食动态打分与《花束》彩蛋** | `v1.0` | 覆盖日式拉面、中式汤面、拌面炒面、意面、乌冬、米线粉类、深夜泡面等 8 大品类；支持 **0.5 分步进手绘面碗打分**、四维动态雷达图、8 枚橡皮印章与保存后「走出店门前记得摘下纸围裙哦」温柔彩蛋 |
| **纯本地 Canvas 海报工坊** | `v1.0` | 内置 **花束手账（3:4）**、**日式面馆小票**、**极简拍立得（9:16）** 三套 2x 高清模板，纯原生 Canvas 绘制，iOS 原生分享存相册 |
| **我的面食小馆与清单联动** | `v1.0–2.0` | **5 栏对称底部导航**（`面账 / 附近 / + 记一碗 / 清单 / 我的`）；想吃清单支持记录地址、一键复制导航与「我吃到了！去打分 →」转正式手账；自带私藏红黑榜、8 枚成就印章、JSON 导出与 D1 每日定时加密备份 |
| **iOS PWA + 离线优先云同步** | `v1.5` | 先落本地 IndexedDB（Dexie v3），断网秒开秒记；联网自动与云端 D1 / SQLite 双向 LWW 合并，换手机登录账号一键找回全部手账与照片 |

---

## 🤖 AI 选面小助手：4 阶段严格条件 Workflow + Tools 架构（v3.0 → v3.4）

采用 **确定性 4 阶段工作流 + 否定优先硬条件引擎 + 结构化工具调用**（固定最多 2 次 LLM 调用 + Stage 2 全并发 Tools + 按需实测步行路线核验 + Stage 4 `poiId` 白名单与忌口菜品净化），确保零假店、不越界、快响应、高可用：

```mermaid
flowchart TD
    User["📱 用户自然语言 + 当前位置 + 本地口味摘要"] --> API["POST /api/ai/recommend (SSE 流式)"]

    subgraph WF["⚙️ 4 阶段确定性 Workflow（Cloudflare Worker）"]
        S1["Stage 1 · Intent & Craving Planner<br/>DeepSeek Function Calling：共情回应 + 面类建议 + 搜店参数"]
        S2["Stage 2 · Parallel Tool Runner<br/>并发调用 5 个确定性 Tools + 黑名单/营业状态过滤"]
        S3["Stage 3 · Candidate Reranker<br/>调用 emit_recommendations 精选 Top 3~5 家真店与点单建议"]
        S4["Stage 4 · Grounding Verifier & Hydrator<br/>强制校验 poiId 白名单 + 回填完整门店实拍与导航数据"]
    end

    subgraph Tools["🧰 注册工具集（Tools）"]
        T1["get_user_taste_profile<br/>D1 + 本地手账 DNA / 避雷黑名单 / 想吃清单"]
        T2["search_nearby_shops<br/>腾讯 LBS 1~2 关键词并发召回"]
        T3["enrich_amap_details<br/>高德 v5 评分 / 人均 / 营业时间 / 实拍图 (1.3s硬限时)"]
        T4["query_community_reviews<br/>D1 我的评分 + 匿名面友口碑"]
        T5["filter_and_score_candidates<br/>剔除黑名单 / 判定营业中 / 预算初筛 Top 12"]
    end

    Fallback["🛡️ 三重高可用兜底<br/>DeepSeek → Cloudflare Workers AI (Qwen3) → 本地规则引擎"]

    API --> S1
    S1 -.异常自动切换.-> Fallback
    S1 -->|"SSE event: plan（~2-3s 先出面类建议）"| User
    S1 --> S2
    S2 --> T1 & T2 & T3 & T4
    T1 & T2 & T3 & T4 --> T5
    T5 -->|"Top 12 真实候选店"| S3
    S3 --> S4
    S4 -->|"SSE event: result（可交互真店卡片 + 追问微调）"| User
```

---

## 🔄 产品核心使用流程

```mermaid
flowchart LR
    AI["✨ AI 选面小助手<br/>说出心情 / 预算 / 忌口"] -->|"4 阶段 Workflow 荐店"| Shop["📍 门店探店档案<br/>高德评分 · 实拍图 · 一键复制约饭<br/>直达点评 / 小红书 / 地图导航"]
    NB["🧭 附近找面雷达<br/>GPS / 商圈搜附近面馆"] --> Shop

    Shop -->|"想吃收藏"| W1["📌 小馆「想吃清单」"]
    W1 -->|"拔草一键带入"| B
    Shop -->|"吃完直接打分"| B

    A["🍜 吃完一碗面"] --> B["点击底部「+ 记一碗」<br/>支持快捷选附近面馆"]
    B --> C["拍图压缩 + 选品类<br/>0.5 步进面碗打分 + 盖橡皮章"]
    C --> D["秒存本地 IndexedDB<br/>弹出纸围裙温柔彩蛋"]
    D --> F["🎨 打卡海报工坊<br/>手账 / 小票 / 拍立得 3 套模板"]
    D --> G["☁️ 联网自动双向云同步<br/>照片与记录安全上云"]
```

---

## 🏗️ 离线优先 + 空间隔离 + 双云同构架构（v4.0）

同一套前端 PWA（IndexedDB Dexie v6 多账号空间隔离与多来源草稿箱 + 本地统一门店索引 `shopIndex` + 时光手账 `timeJournal` + 口味画像 `tasteProfile` + 城市护照 `passport` + Workbox）与同构 Hono REST API（Sync v2 + `public_contributions` 公开快照隔离 + 单图脱敏视觉识面 + `/api/preferences/taste` + `/api/meetups/*` 匿名限时投票），同时支持 **Cloudflare 边缘全家桶（主开发）** 和 **国内直连单容器（Node 22 SQLite + Docker / Sealos）** 两种部署方式：

```mermaid
flowchart TD
    subgraph Client["📱 iPhone Safari / PWA（离线优先 · 多账号隔离）"]
        UI["React 19 + TypeScript + Tailwind v4<br/>站酷快乐体异步分包 + 5 栏对称底导 + AuthImage"]
        IDB["IndexedDB (Dexie.js v6 · spaceId 物理隔离)<br/>spaceEntries · spaceWishes · shopPrefs · entryDrafts · tastePrefs · passportPrefs"]
        IDX["本地聚合引擎 (shopIndex · timeJournal · tasteProfile · passport)<br/>F1 足迹 · F2 心愿 · F3 复吃 · F5 时光手账 · F6 画像 · F8 护照与隐私海报"]
        SW["Workbox Service Worker<br/>离线 App Shell · 字体分包 · 仅缓存 pub-* 公开图"]
        Backup["离线完整 ZIP 归档 (fflate + SHA-256)<br/>去重媒体打包 · 差异预演恢复 · 隔离暂存"]
        Sync["Sync v2 引擎 (change_seq / opId / localRev) + SSE AI + Meetup 客户端"]
    end

    UI --> IDB & IDX & Backup & Sync
    SW -.离线缓存静态资源/字体.-> UI

    subgraph ServerB["☁️ 主开发架构：Cloudflare Workers 全家桶"]
        CFWorker["Cloudflare Workers + Hono<br/>/api/sync/v2 · /contributions · /preferences/taste · /meetups/* · /places · /ai"]
        D1["Cloudflare D1 (SQLite · 0001~0006 纯增量迁移)<br/>users · entries · wishes · public_contributions · user_taste_prefs · meetup_events/votes"]
        WAI["Cloudflare Workers AI<br/>Qwen3-30B + Llama-3.2-11B-Vision (兜底)"]
        CFWorker --> D1 & WAI
    end

    subgraph External["🌐 外部开放服务（全部由 Worker Secret / 安全代理鉴权）"]
        QQ["腾讯位置服务 LBS<br/>逆地理 / 商圈 / 附近搜店 / 多模式路线规划"]
        Amap["高德 Web服务 v5 & JS API 2.0<br/>评分 / 实时天气 / 马卡龙底图 (/_AMapService 安全代理)"]
        Baidu["百度地图 Place v3 (v3.3 可选门控)<br/>BAIDU_ENABLED=1 时启用三源口碑融合"]
        DeepSeek["DeepSeek OpenAI 兼容 API<br/>AI 选面主推理引擎 (low-effort + R7 严格条件)"]
    end

    subgraph ServerA["🇨🇳 国内直连容器（Sealos / Docker）"]
        NodeAPI["Node 22 + Hono API (v3.4 同构对齐)<br/>node:sqlite (WAL) + /data 持久卷"]
    end

    Sync <-->|"HTTPS 同源 REST & SSE"| CFWorker
    Sync <-->|"HTTPS 同源 REST & SSE"| NodeAPI
    CFWorker --> QQ & Amap & Baidu & DeepSeek
```

---

## 📂 项目目录结构

```text
men-note/
├── src/                               # 前端 React 19 + TypeScript PWA
│   ├── components/
│   │   ├── CoverArtSheet.tsx          # v4.1 F9 画一碗面（独立授权 / 裁剪 / 90s 等待 / 16:11 & 1:1 实卡预览）
│   │   ├── TasteProfileModal.tsx      # v4.0 F6 可解释近 90 天口味画像、显式忌口红线与个性化开关
│   │   ├── MeetupCreateSheet.tsx      # v4.0 F7 发起面友约饭投票（2~5 家多选 + 公开卡片预览 + 15 分钟守卫）
│   │   ├── MeetupRoomModal.tsx        # v4.0 F7 免登录匿名投票房间（改票去重 / 平票定店 / 独立导航 / 私密记一碗）
│   │   ├── NoodlePassportModal.tsx    # v4.0 F8 城市吃面护照（3 栏手绘橡皮章 / 追溯首达手账 / 隐私护照海报）
│   │   ├── NoodleCalendarView.tsx     # v3.7 F5 可翻回原文的周一起始吃面面历（封面/多碗角标/年月快跳/筛选/补记）
│   │   ├── TimeReportModal.tsx        # v3.7 F5 01–06 章节月度报告与年度回忆（挑封面/12月柱图/四季/年度瞬间）
│   │   ├── ReportPosterModal.tsx      # v3.7 F5 隐私优先报告分享工坊（月度 3:4 / 年度 9:16 逐页导出）
│   │   ├── VisionPhotoSheet.tsx       # v3.6 F4 单图授权 AI 拍照识面（N 选 1 + 裁剪 + 脱敏说明 + 改名防覆盖核对）
│   │   ├── EntryFormSheet.tsx         # v3.6 F4 30 秒快记表单（未评分初态 + 常去店 + EXIF 补记 + 多来源草稿 + 笔记润色）
│   │   ├── FootprintView.tsx          # v3.5 F1 我的吃面足迹（城市/月份/6态筛选 + 地图/列表等价 + 半屏卡）
│   │   ├── LocationBackfillModal.tsx  # v3.5 F1 待补位置批量绑定与撤销弹窗
│   │   ├── FootprintPosterModal.tsx   # v3.5 F1 纯本地 Canvas 手绘位置示意足迹海报（默认隐私保护）
│   │   ├── WishFormSheet.tsx          # v3.5 F2 共用可编辑想吃小卡（理由与备注分栏 + 防重 + 搜分店）
│   │   ├── ShopArchiveSheet.tsx       # v3.5 F3 老店复吃档案（到店日数 + 照上次点 + 面单别名 + 趋势图）
│   │   ├── AiNoodleSheet.tsx          # v3.0–3.5 AI 选面小助手（R7 硬/软条件 + 智能收藏带入理由）
│   │   ├── PlaceDetailSheet.tsx       # v2.1–3.5 店铺探店档案（个人到店摘要 + 站内路线 + 双平台口碑）
│   │   ├── PlaceRoutePanel.tsx        # v3.2–3.4 站内多模式路线规划 + 预计到达时间与打烊/午休提醒
│   │   ├── NoodleMapView.tsx          # v3.2–3.5 高德 2.0 交互地图（附近找店 + 足迹状态标点/缩放聚合）
│   │   ├── PublishReviewSheet.tsx     # v3.4 显式发布面友评价抽屉（仅评分 / 140字短评 + 0~1 图预览）
│   │   ├── PrivacyReviewsModal.tsx    # v3.4 隐私与已发布管理（旧版暂停清单 + 单条/批量撤回）
│   │   ├── TrashModal.tsx             # v3.4 30 天回收站（剩余天数、恢复私密、二次确认彻底删除）
│   │   ├── BackupModal.tsx            # v3.4 离线完整 ZIP / JSON 导出与非破坏性差异预演恢复
│   │   ├── SyncConflictModal.tsx      # v3.4 多端编辑冲突三选一处理弹窗
│   │   ├── GuestMergeModal.tsx        # v3.4 游客→首登幂等选择性合并向导
│   │   ├── AuthImage.tsx              # v3.4 私密手账照片 Bearer 鉴权与内存 Blob 清理组件
│   │   ├── ErrorBoundary.tsx          # v3.1 暖纸风全局错误兜底恢复页
│   │   ├── BottomNav.tsx              # 5 栏对称底部导航（面账 / 附近 / + 记一碗 / 清单 / 我的）
│   │   ├── EntryDetailView.tsx        # 博客风详情页（流派风格展示 + 店名直达老店档案 + 分享给面友 + 移入回收站）
│   │   ├── PosterStudioModal.tsx      # 3 套 2x 高清 Canvas 打卡海报工坊
│   │   ├── CloudAccountModal.tsx      # 跨手机云端账号、7 态同步状态与锁定/清空退出管理
│   │   └── icons/NoodleIcons.tsx      # 全套定制手绘 SVG 图标与橡皮印章
│   ├── pages/
│   │   ├── JournalHome.tsx            # 面账首页（示例隔离计数 + 已完成月份回顾卡 + 手账流/拍立得/面历三视图）
│   │   ├── NearbyPage.tsx             # 附近找面 | 我的足迹双模式 + 附近想吃横条提醒
│   │   └── PavilionPage.tsx           # 智能想吃清单 + 常去面馆/红黑榜 + 我的面食小馆（时光手账入口/隐私/ZIP/版本检测）
│   ├── db/                            # Dexie IndexedDB v6 多账号隔离空间、多来源草稿箱、shopPrefs / reportPrefs / tastePrefs / passportPrefs
│   ├── services/                      # api.ts（含口味偏好/约饭投票/识面/润色）· sync.ts（Sync v2）· ai.ts（SSE）
│   └── utils/                         # tasteProfile.ts · passport.ts · passportPosterRenderer.ts · timeJournal.ts · shopIndex.ts
├── worker/                            # Cloudflare Workers + D1 + Workers AI 主后端
│   ├── migrations/
│   │   ├── 0001_init.sql              # 基础用户、手账、清单、照片表结构
│   │   ├── 0002_places_and_reviews.sql # 增量迁移：POI 关联与评价索引
│   │   ├── 0003_v34_reliability.sql   # v3.4 增量迁移：public_contributions / Sync v2 游标 / 30 天回收站 / 媒体可见性
│   │   ├── 0004_v35_footprint_wish_archive.sql # v3.5 增量迁移：城市/时刻/规格/私人提醒/心愿理由与完成状态
│   │   ├── 0005_v36_quick_entry_vision.sql     # v3.6 增量迁移：面食流派/细分风格/显式评分与品类标记
│   │   ├── 0006_v40_world.sql                  # v4.0 纯增量迁移：user_taste_prefs / meetup_events / meetup_votes
│   │   └── 0007_v41_cover_art.sql              # v4.1 纯增量迁移：entries 追加 cover_art / cover_art_source / cover_mode
│   └── src/
│       ├── index.ts                   # Hono 路由（Auth / Sync v2 / Contributions / Taste Prefs / Meetups / Places / AI）
│       ├── meetup.ts                  # v4.0–4.1 F7 约饭限时状态机、邀请修复、公开快照净化、匿名去重与懒清理
│       ├── contributions.ts           # v3.4 独立公开快照发布、克隆公开图与撤回逻辑（零私人提醒泄露）
│       ├── syncV2.ts                  # v3.4–4.1 单调 change_seq、opId 幂等、冲突检测与 coverArt 同步
│       ├── storage.ts                 # v3.4 私密/公开媒体隔离存储与撤回即刻 410
│       ├── places.ts                  # 腾讯 LBS + 高德 v5 + 可选百度 v3（BAIDU_ENABLED=1 门控）
│       └── ai/                        # v3.0–4.1 Workflow + Tools 选面引擎 + vision.ts + coverImage.ts
├── server/                            # Node 22 原生 SQLite 同构单容器后端（Sealos / Docker，含 v3.4–v4.1 全量对齐：v34.ts / v36.ts / v40.ts / v41.ts）
├── tests/                             # Vitest 自动化测试（14 个文件 / 89 项：v34–v40 / v40-meetup-invite / v41-cover-image）
├── scripts/
│   ├── backup-d1.sh                   # Cloudflare D1 一键本地备份脚本（自动保留近 30 份）
│   └── upgrade-cloudflare.sh          # Cloudflare 本地一键安全升级脚本（质检→备份→迁移→部署→线上抽检）
├── docs/
│   ├── PRD.md                         # 产品需求文档总览与变更记录（v1.0–v4.1）
│   ├── CHANGELOG.md                   # 全版本 Tag 变更日志（v1.0.0–v4.1.4）
│   ├── PRD-v3.4-v4.0.md               # v3.4–v4.0 完整产品规格说明书
│   ├── RELEASE_v3.4.md                # v3.4.0 可靠与安心全栈升级发布说明
│   ├── RELEASE_v3.5.md                # v3.5.0 发布、迁移与双云部署操作手册
│   ├── RELEASE_v3.6.md                # v3.6.0 发布、迁移与视觉服务配置操作手册
│   ├── RELEASE_v3.6.1.md              # v3.6.1 版本检测与安全清缓存刷新说明
│   ├── RELEASE_v3.7.md                # v3.7.0 发布与 AC20/AC21 验收手册（零数据库迁移）
│   ├── RELEASE_v4.0.md                # v4.0.0 发布、0006 迁移与 AC22–AC24 验收手册
│   ├── RELEASE_v4.1.md                # v4.1.0–4.1.4 发布、0007 迁移与 F9 实拍验收手册
│   ├── AI_RECOMMEND_DESIGN.md         # v3.0 AI 选面 Workflow + Tools 架构设计文档
│   ├── DB_OPS.md                      # D1 & Sealos SQLite 查询、重置密码与迁移运维手册
│   ├── MenNote-README.pdf             # PDF 版项目说明书（待同步至 v4.1；当前为 v4.0 · 3 页精编）
│   ├── cover-art/                     # v4.1 F9 三张示例原图与接口实测样本
│   └── screenshots/                   # 32 张 390×844 移动端实机界面截图（v1.0–v4.1）
├── wrangler.toml                      # Cloudflare Workers + Assets + D1 + Workers AI 配置
├── Dockerfile                         # 多阶段精简 node:22-alpine 镜像
└── .github/workflows/
    ├── docker.yml                     # 自动构建 linux/amd64 镜像推送至 GHCR
    └── backup-d1.yml                  # 每日定时加密备份远程 Cloudflare D1
```

---

## 🚀 本地开发、密钥配置与云端部署

### 1. 本地联调（Cloudflare Worker 本地模拟）

```bash
pnpm install

# 1. 创建本地密钥文件 .dev.vars（已加入 .gitignore，切勿提交到 Git）
cat > .dev.vars << 'EOF'
TENCENT_LBS_KEY=你的腾讯位置服务Key
AMAP_WEB_KEY=你的高德Web服务Key
AMAP_JS_KEY=你的高德Web端JSKey
AMAP_JS_SECURITY_CODE=你的高德Web端安全密钥
AI_BASE_URL=https://你的OpenAI兼容接口/v1
AI_API_KEY=你的模型APIKey
AI_MODEL=deepseek-v4.1-flash
# v4.1 F9 首页插画封面（可选，独立于 AI_API_KEY）
IMAGE_API_KEY=你的生图服务APIKey
IMAGE_BASE_URL=https://xuseny.online/v1
IMAGE_MODEL=gpt-image-2
EOF

# 2. 初始化本地 D1 表结构并启动前后端
pnpm db:migrate:local
pnpm dev:worker   # 终端 1（端口 8787）
pnpm dev          # 终端 2（端口 5178，/api 自动代理到 8787）
```

### 2. 一键部署至 Cloudflare Workers + D1

```bash
# 首次部署或增量升级表结构（对生产数据零破坏）
pnpm db:migrate:remote

# 加密写入线上 Worker Secrets（密钥永不进代码库）
npx wrangler secret put TENCENT_LBS_KEY
npx wrangler secret put AMAP_WEB_KEY
npx wrangler secret put AMAP_JS_KEY
npx wrangler secret put AMAP_JS_SECURITY_CODE
npx wrangler secret put AI_BASE_URL
npx wrangler secret put AI_API_KEY
npx wrangler secret put AI_MODEL
npx wrangler secret put IMAGE_API_KEY   # v4.1 F9 首页插画封面独立密钥

# 推荐：日常迭代开发完成后本地一键安全升级 Cloudflare（先 --dry-run 预演，再正式执行）
pnpm run upgrade:cf -- --dry-run
pnpm run upgrade:cf

# 或手动分步部署与备份
pnpm run deploy
pnpm run backup:d1
```

### 3. 文档导航
- **全版本 Tag 更新日志（v1.0.0–v4.1.4）**：[docs/CHANGELOG.md](docs/CHANGELOG.md)
- **v4.1.0–4.1.4 发布、F9 实拍验收与约饭修复说明**：[docs/RELEASE_v4.1.md](docs/RELEASE_v4.1.md)
- **v4.0.0 发布与迁移验收手册（Runbook）**：[docs/RELEASE_v4.0.md](docs/RELEASE_v4.0.md)
- **v3.7.0 发布与验收手册（Runbook）**：[docs/RELEASE_v3.7.md](docs/RELEASE_v3.7.md)
- **v3.6.1 版本检测与安全刷新说明**：[docs/RELEASE_v3.6.1.md](docs/RELEASE_v3.6.1.md)
- **v3.6.0 发布与视觉服务配置手册**：[docs/RELEASE_v3.6.md](docs/RELEASE_v3.6.md)
- **v3.5.0 正式发版与部署手册（Runbook）**：[docs/RELEASE_v3.5.md](docs/RELEASE_v3.5.md)
- **v3.4.0 可靠与安心升级发布说明**：[docs/RELEASE_v3.4.md](docs/RELEASE_v3.4.md)
- **PDF 版完整说明书**：[docs/MenNote-README.pdf](docs/MenNote-README.pdf)
- **Cloudflare 边缘部署指南**：[DEPLOY_CLOUDFLARE.md](DEPLOY_CLOUDFLARE.md)
- **国内手机免代理直连（Sealos / Docker）**：[DEPLOY_CHINA.md](DEPLOY_CHINA.md)
- **数据库查询、重置密码与备份迁移**：[docs/DB_OPS.md](docs/DB_OPS.md)
- **完整产品需求文档（PRD）**：[docs/PRD.md](docs/PRD.md)
- **v3.0 AI 选面设计文档（Workflow + Tools）**：[docs/AI_RECOMMEND_DESIGN.md](docs/AI_RECOMMEND_DESIGN.md)

---

<div align="center">
  <sub>🍜 吃完这碗面，走出店门前记得摘下纸围裙哦。</sub>
</div>
