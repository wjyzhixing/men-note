#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# 《麺と私 · 吃面手账》Cloudflare Workers + D1 一键安全升级发布脚本
# 用法：
#   pnpm run upgrade:cf              # 标准交互式升级（质检 → 备份 D1 → 增量迁移 → 部署 → 线上验收）
#   pnpm run upgrade:cf -- --dry-run # 仅执行本地质检与远端只读预演（不改动线上库、不部署）
#   pnpm run upgrade:cf -- --yes     # 跳过二次确认直接执行全流程
# ==============================================================================

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
DB_NAME="${D1_DB_NAME:-men-note-db}"
PROD_URL="${PROD_URL:-https://noodle.whmjack.cc.cd}"

DRY_RUN=0
SKIP_CHECKS=0
SKIP_BACKUP=0
SKIP_MIGRATE=0
AUTO_YES=0

usage() {
  cat <<'EOF'
🍜 麺と私 · Cloudflare 一键安全升级脚本

用法:
  bash scripts/upgrade-cloudflare.sh [选项]
  pnpm run upgrade:cf [-- 选项]

选项:
  --dry-run       只跑本地质检与远端只读预览（不备份、不迁移、不部署）
  --yes, -y       跳过交互确认（适合已确认分支与迁移清单后一键发布）
  --skip-checks   跳过 pnpm typecheck 与 pnpm test（不推荐，仅紧急修复使用）
  --skip-backup   跳过发版前远程 D1 导出备份
  --skip-migrate  跳过远程 D1 迁移步骤
  --url <URL>     指定线上健康检查域名（默认 https://noodle.whmjack.cc.cd）
  -h, --help      显示本帮助信息
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --) ;;
    --dry-run) DRY_RUN=1 ;;
    --yes|-y) AUTO_YES=1 ;;
    --skip-checks) SKIP_CHECKS=1 ;;
    --skip-backup) SKIP_BACKUP=1 ;;
    --skip-migrate) SKIP_MIGRATE=1 ;;
    --url)
      shift
      PROD_URL="${1:-$PROD_URL}"
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "❌ 未知参数：$1"
      echo "运行 --help 查看可用选项。"
      exit 1
      ;;
  esac
  shift
done

step() {
  echo ""
  echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
  echo "🍜 $1"
  echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
}

query_remote_counts() {
  npx wrangler d1 execute "$DB_NAME" --remote --command \
    "SELECT (SELECT COUNT(*) FROM users) AS users, (SELECT COUNT(*) FROM entries) AS entries, (SELECT COUNT(*) FROM wishes) AS wishes, (SELECT COUNT(*) FROM media_blobs) AS photos, (SELECT COUNT(*) FROM public_contributions) AS contribs;" \
    2>/dev/null || echo "⚠️ 无法读取远程表行数（可能是首次建库或未登录 Wrangler）"
}

cd "$PROJECT_DIR"

# ------------------------------------------------------------------------------
# 1. Git 状态与 Cloudflare 登录检查
# ------------------------------------------------------------------------------
step "1/6 检查 Git 分支状态与 Wrangler 登录态"

BRANCH="$(git rev-parse --abbrev-ref HEAD 2>/dev/null || echo 'unknown')"
COMMIT="$(git log -1 --oneline 2>/dev/null || echo 'unknown')"
TAGS="$(git tag --points-at HEAD 2>/dev/null | tr '\n' ' ' | sed 's/ $//')"
echo "📌 当前分支: $BRANCH"
echo "📌 当前提交: $COMMIT${TAGS:+  [tag: $TAGS]}"

DIRTY_FILES="$(git status --short | grep -v 'tsconfig\.tsbuildinfo$' || true)"
if [[ -n "$DIRTY_FILES" ]]; then
  echo "⚠️ 检测到工作区存在未提交改动："
  echo "$DIRTY_FILES"
fi

if [[ "${BRANCH}" != "main" ]]; then
  echo "⚠️ 提示：当前不在 main 分支（正在 ${BRANCH}）。正式发版通常建议先 fast-forward 合入 main。"
fi

if ! npx wrangler whoami >/dev/null 2>&1; then
  echo "❌ 当前未登录 Cloudflare Wrangler，请先执行：npx wrangler login"
  exit 1
fi
echo "✅ Wrangler 已登录 Cloudflare"

# ------------------------------------------------------------------------------
# 2. 本地质量门禁与构建
# ------------------------------------------------------------------------------
step "2/6 本地类型检查、自动化测试与前端构建"

if [[ "$SKIP_CHECKS" -eq 0 ]]; then
  echo "▶ 运行 pnpm typecheck..."
  pnpm typecheck
  echo "▶ 运行 pnpm test..."
  pnpm test
else
  echo "⏭️ 已跳过 typecheck / test（--skip-checks）"
fi

echo "▶ 运行 pnpm build（编译 PWA 静态产物）..."
pnpm build

# ------------------------------------------------------------------------------
# 3. 预览待执行的远程 D1 迁移清单
# ------------------------------------------------------------------------------
step "3/6 预览远程 D1 ($DB_NAME) 待执行迁移"

npx wrangler d1 migrations list "$DB_NAME" --remote || true

if [[ "$DRY_RUN" -eq 1 ]]; then
  echo ""
  echo "✅ [DRY-RUN 完成] 以上为本地质检与远端只读预览结果，未修改任何线上数据库或 Worker！"
  echo "👉 确认无误后运行：pnpm run upgrade:cf"
  exit 0
fi

# ------------------------------------------------------------------------------
# 交互确认（防止误发生产）
# ------------------------------------------------------------------------------
if [[ "$AUTO_YES" -eq 0 ]]; then
  echo ""
  read -r -p "🚀 即将备份远程 D1、执行增量迁移并部署到 Cloudflare 生产（${PROD_URL}），确认继续？[y/N] " CONFIRM
  if [[ ! "$CONFIRM" =~ ^[Yy]$ ]]; then
    echo "🛑 已取消发布，线上生产环境未做任何变更。"
    exit 0
  fi
fi

# ------------------------------------------------------------------------------
# 4. 备份远程 D1 并记录发版前行数
# ------------------------------------------------------------------------------
step "4/6 备份远程 D1 并留存发版前行数快照"

echo "📊 发版前远程库行数："
query_remote_counts

if [[ "$SKIP_BACKUP" -eq 0 ]]; then
  bash "$SCRIPT_DIR/backup-d1.sh"
else
  echo "⏭️ 已跳过远程 D1 备份（--skip-backup）"
fi

# ------------------------------------------------------------------------------
# 5. 执行远程 D1 增量迁移并校验行数无损
# ------------------------------------------------------------------------------
step "5/6 应用远程 D1 增量迁移 & 部署 Cloudflare Worker"

if [[ "$SKIP_MIGRATE" -eq 0 ]]; then
  echo "▶ 应用远程 D1 增量迁移..."
  npx wrangler d1 migrations apply "$DB_NAME" --remote
  echo "📊 迁移后远程库行数（请核对与发版前一致）："
  query_remote_counts
else
  echo "⏭️ 已跳过远程 D1 迁移（--skip-migrate）"
fi

echo "▶ 发布 Worker 与 PWA 静态资源..."
npx wrangler deploy

# ------------------------------------------------------------------------------
# 6. 线上健康检查与私密照片鉴权抽检
# ------------------------------------------------------------------------------
step "6/6 线上健康检查与安全抽检（${PROD_URL}）"

HEALTH_JSON="$(curl -fsS "$PROD_URL/api/health" || true)"
if [[ -n "$HEALTH_JSON" ]]; then
  echo "✅ /api/health 返回："
  echo "$HEALTH_JSON"
else
  echo "⚠️ 未能访问 $PROD_URL/api/health（可能是国内直连网络未走代理，可稍后手动验证）"
fi

PRIV_STATUS="$(curl -s -o /dev/null -w "%{http_code}" "$PROD_URL/api/uploads/private-check-nonexistent.jpg" || echo "000")"
if [[ "$PRIV_STATUS" == "401" ]]; then
  echo "✅ 私密照片接口未鉴权返回 HTTP 401（安全边界正常）"
else
  echo "⚠️ 私密照片抽检返回 HTTP $PRIV_STATUS（若为 000 可能是本地网络未连外网，非 401 请手动确认）"
fi

echo ""
echo "🎉 Cloudflare 生产升级完成！"
echo "   线上主站：$PROD_URL"
echo "   如需应急回滚：git checkout <上一稳定Tag> && pnpm build && npx wrangler deploy"
