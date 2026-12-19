# MenNote v3.6.1 发布说明（版本检测与安全清缓存刷新）

- **Tag**：`v3.6.1`（`7a04d9f`）
- **发布日期**：2026-12-13
- **数据库迁移**：无（纯前后端轻升级）

## 核心变更
1. **双端版本探测**：`/api/health` 在 Cloudflare Worker 与 Node 服务端同步输出 `appVersion`，并附带 `Cache-Control: no-store` 防止 CDN 或 Service Worker 缓存旧版本信息。
2. **Workbox 即时接管**：启用 `skipWaiting`、`clientsClaim` 与 `cleanupOutdatedCaches`，缩短移动端 PWA 更新等待时间。
3. **「我的 → 手账设置与隐私备份 → 版本检测与刷新升级」卡片**：
   - 新增 `src/utils/appUpdate.ts` 与测试 `tests/v36-app-update.test.ts`（6 项）；
   - 实时比对当前客户端版本、线上 `appVersion` 及等待中的 Service Worker；
   - 联网守卫下执行安全更新：仅注销 Service Worker 并清理静态资源 CacheStorage，**100% 保留 IndexedDB 本机手账与照片**，解决 iPhone Safari / PWA 难以清缓存进入新版的问题。
