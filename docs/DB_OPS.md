# 《麺と私 · 吃面手账》数据库查询与运维命令手册

本手册分别整理了 **Sealos 杭州区（Node 22 + `/data/men-note.db`）** 和 **Cloudflare D1（`men-note-db`）** 两套环境的常用管理命令，直接复制即可运行。

> **区分两套环境**：
> - 访问 `https://vstanvxhhpvq.sealoshzh.site` 产生的数据 → 存在 **Sealos 容器 `/data/men-note.db` 和 `/data/uploads/`**；
> - 访问 `https://noodle.whmjack.cc.cd` / `https://men-note.wjy19971220.workers.dev` 产生的数据 → 存在 **Cloudflare D1 `men-note-db`**。

---

## 一、Sealos 杭州区（`/data/men-note.db`）常用命令

### 如何进入容器终端
1. 打开 [Sealos 杭州区](https://hzh.sealos.run) → **应用管理** → 点进 **`men-note`**；
2. 划到底部 **Pod 列表** → 点击 `men-note-0` 右侧的 **终端（Terminal）** 图标；
3. 在弹出的终端里直接粘贴以下命令（容器自带 Node 22 原生 SQLite，无需安装额外工具）。

### 1. 查看所有注册用户
```bash
node --experimental-sqlite -e "const { DatabaseSync } = require('node:sqlite'); const db = new DatabaseSync('/data/men-note.db'); console.table(db.prepare('SELECT id, username, nickname, datetime(created_at/1000, \"unixepoch\", \"localtime\") AS created_at FROM users ORDER BY created_at DESC').all());"
```

### 2. 统计每个用户的吃面碗数与平均分
```bash
node --experimental-sqlite -e "const { DatabaseSync } = require('node:sqlite'); const db = new DatabaseSync('/data/men-note.db'); console.table(db.prepare('SELECT u.username, u.nickname, COUNT(e.id) AS bowls, ROUND(AVG(e.overall_score), 2) AS avg_score FROM users u LEFT JOIN entries e ON u.id = e.user_id AND e.deleted_at IS NULL GROUP BY u.id').all());"
```

### 3. 查看最近的吃面记录明细
```bash
node --experimental-sqlite -e "const { DatabaseSync } = require('node:sqlite'); const db = new DatabaseSync('/data/men-note.db'); console.table(db.prepare('SELECT u.username, e.eaten_at, e.noodle_name, e.shop_name, e.category, e.overall_score, e.price FROM entries e JOIN users u ON u.id = e.user_id WHERE e.deleted_at IS NULL ORDER BY e.eaten_at DESC, e.created_at DESC LIMIT 30').all());"
```

### 4. 查看想吃清单（Wish List）
```bash
node --experimental-sqlite -e "const { DatabaseSync } = require('node:sqlite'); const db = new DatabaseSync('/data/men-note.db'); console.table(db.prepare('SELECT u.username, w.shop_name, w.recommended_noodle, w.visited, w.area FROM wishes w JOIN users u ON u.id = w.user_id WHERE w.deleted_at IS NULL ORDER BY w.created_at DESC').all());"
```

### 5. 查看照片目录与磁盘空间占用
```bash
du -sh /data /data/men-note.db /data/uploads && ls -lh /data/uploads | head -n 30
```

### 6. 帮忘记密码的用户重置新密码
将下面命令中的 `目标用户名` 和 `新密码123456` 替换后执行（会自动用与后端一致的 PBKDF2-SHA256 重新加盐加密，并强制旧会话失效）：
```bash
node --experimental-sqlite -e "const crypto=require('node:crypto'); const {DatabaseSync}=require('node:sqlite'); const db=new DatabaseSync('/data/men-note.db'); const u='目标用户名', p='新密码123456'; const salt=crypto.randomBytes(16); const hash=crypto.pbkdf2Sync(p,salt,100000,32,'sha256').toString('hex'); const r=db.prepare('UPDATE users SET password_hash=?, password_salt=? WHERE username_lower=?').run(hash, salt.toString('hex'), u.toLowerCase()); console.log('updated rows:', r.changes);"
```

### 7. 删除指定测试账号（级联清理其记录与会话）
```bash
node --experimental-sqlite -e "const { DatabaseSync } = require('node:sqlite'); const db = new DatabaseSync('/data/men-note.db'); db.exec('PRAGMA foreign_keys = ON'); const r = db.prepare('DELETE FROM users WHERE username_lower = ?').run('要删除的用户名'.toLowerCase()); console.log('deleted:', r.changes);"
```

### 8. 导出整个 `/data` 备份（数据库 + 全部照片）
```bash
# 先把 WAL 合并进主库文件，保证单文件完整
node --experimental-sqlite -e "const { DatabaseSync } = require('node:sqlite'); new DatabaseSync('/data/men-note.db').exec('PRAGMA wal_checkpoint(TRUNCATE);');"
tar -czf /tmp/men-note-data-backup.tar.gz -C /data men-note.db uploads
ls -lh /tmp/men-note-data-backup.tar.gz
```

---

## 二、Cloudflare D1（`men-note-db`）常用命令

以下命令均在本地项目目录 `/Users/whmjack/Downloads/AIPSC/men-note` 下运行：

```bash
cd /Users/whmjack/Downloads/AIPSC/men-note
```

### 1. 查看所有注册用户
```bash
npx wrangler d1 execute men-note-db --remote --command "SELECT id, username, nickname, datetime(created_at/1000, 'unixepoch', 'localtime') AS created_at FROM users ORDER BY created_at DESC;"
```

### 2. 统计每个用户的吃面碗数与平均分
```bash
npx wrangler d1 execute men-note-db --remote --command "SELECT u.username, u.nickname, COUNT(e.id) AS bowls, ROUND(AVG(e.overall_score), 2) AS avg_score FROM users u LEFT JOIN entries e ON u.id = e.user_id AND e.deleted_at IS NULL GROUP BY u.id;"
```

### 3. 查看最近的吃面记录明细
```bash
npx wrangler d1 execute men-note-db --remote --command "SELECT u.username, e.eaten_at, e.noodle_name, e.shop_name, e.category, e.overall_score, e.price FROM entries e JOIN users u ON u.id = e.user_id WHERE e.deleted_at IS NULL ORDER BY e.eaten_at DESC, e.created_at DESC LIMIT 30;"
```

### 4. 查看想吃清单
```bash
npx wrangler d1 execute men-note-db --remote --command "SELECT u.username, w.shop_name, w.recommended_noodle, w.visited, w.area FROM wishes w JOIN users u ON u.id = w.user_id WHERE w.deleted_at IS NULL ORDER BY w.created_at DESC;"
```

### 5. 查看 D1 中已存储的照片数量与大小
```bash
npx wrangler d1 execute men-note-db --remote --command "SELECT COUNT(*) AS photo_count, ROUND(COALESCE(SUM(size_bytes), 0) / 1024.0 / 1024.0, 2) AS total_mb FROM media_blobs;"
```

### 6. 帮忘记密码的用户重置新密码（两步）
先在本地终端生成新密码的 `hash` 和 `salt`：
```bash
node -e "const c=require('node:crypto'); const s=c.randomBytes(16); const h=c.pbkdf2Sync('新密码123456',s,100000,32,'sha256').toString('hex'); console.log('HASH=' + h); console.log('SALT=' + s.toString('hex'));"
```
再把输出的 `HASH` 和 `SALT` 填进下面命令执行：
```bash
npx wrangler d1 execute men-note-db --remote --command "UPDATE users SET password_hash = '替换HASH', password_salt = '替换SALT' WHERE username_lower = '目标用户名';"
```

### 7. 删除指定测试账号
```bash
npx wrangler d1 execute men-note-db --remote --command "DELETE FROM users WHERE username_lower = '要删除的用户名';"
```

### 8. 导出整个线上 D1 数据库为 SQL 文件 & 查看本地导出文件
```bash
# 导出完整备份（建议存到项目外，避免误提交到 Git）
npx wrangler d1 export men-note-db --remote --output=../men-note-d1-backup.sql

# 快速查看导出 SQL 里的用户列表
grep "INSERT INTO.*users" ../men-note-d1-backup.sql

# 将 backup.sql 导入一个新的本地 SQLite 文件并用 sqlite3 查看
rm -f /tmp/inspect.db && sqlite3 /tmp/inspect.db < ../men-note-d1-backup.sql
sqlite3 -header -column /tmp/inspect.db "SELECT id, username, nickname FROM users;"
```

---

## 三、安全注意事项

- **严禁提交备份文件到公开仓库**：`*.sql`、`*.db`、`data/` 已加入 `.gitignore`，导出的备份文件请放在项目目录之外妥善保存。
- **密码安全说明**：数据库中的 `password_hash` 为单向加盐 PBKDF2-SHA256 哈希，无法反查原密码；若用户忘密码，直接按上文第 6 步重置即可。
