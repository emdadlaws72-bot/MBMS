# MySQL Binlog 数据变更追踪工具 - 项目总结

## 项目信息

**项目路径**：`D:\mysql-binlog-tracker`

**启动端口**：3001

**访问地址**：http://localhost:3001

## 项目结构

```
D:\mysql-binlog-tracker/
├── binlog-server.js    # 后端服务器（主程序）
├── package.json        # 项目依赖配置
├── README.md          # 使用说明文档
├── PROJECT_SUMMARY.md # 项目总结（本文档）
└── public/
    ├── index.html      # 前端界面
    └── app.js         # 前端脚本逻辑
```

## 功能特性

### 核心功能

✅ **数据库连接管理**
- 连接到 MySQL 数据库
- 支持自定义主机、端口、用户名、密码
- 连接状态实时显示

✅ **Binlog 事件查询**
- 查询 Binlog 历史事件（使用 `SHOW BINLOG EVENTS`）
- 支持选择特定 Binlog 文件
- 支持自定义起始位置
- 支持限制查询数量

✅ **Binlog 文件管理**
- 列出所有 Binlog 文件（`SHOW BINARY LOGS`）
- 查看文件大小
- 点击可查看某个文件的事件

✅ **服务器状态检查**
- 检查 Binlog 是否启用
- 查看当前 Binlog 文件和位置
- 查看 Binlog 相关系统变量

✅ **事件类型展示**
- 不同颜色区分 Query / Write Rows / Update Rows / Delete Rows
- 完整显示事件信息（位置、类型、内容）
- 代码高亮显示

## 技术实现

### 后端技术栈

- **框架**：Express.js
- **数据库**：MySQL 2 (mysql2)
- **跨域支持**：CORS
- **时间处理**：Moment.js

### 前端技术栈

- **UI 框架**：Bootstrap 5
- **图标库**：Font Awesome 6
- **日期处理**：Moment.js

### Binlog 实现方式

本工具使用 MySQL 内置命令获取 Binlog 事件：

```sql
-- 查询 Binlog 事件
SHOW BINLOG EVENTS [IN 'log_name'] [FROM pos] [LIMIT offset, row_count]

-- 查看 Binlog 文件列表
SHOW BINARY LOGS

-- 查看 Master 状态
SHOW MASTER STATUS
```

## 与原项目的区别

### 原项目（D:\mysql-sql-monitor）

- 用途：查询 Performance Schema 事件记录
- 端口：3000
- 限制：Performance Schema 记录会过期
- 功能：查询执行过的 SQL，支持按业务表筛选

### 新项目（D:\mysql-binlog-tracker）

- 用途：追踪 Binlog 数据变更
- 端口：3001
- 优势：Binlog 持久保存，可查看完整变更历史
- 功能：查询 INSERT/UPDATE/DELETE 等数据变更

## 使用指南

### 步骤 1：启用 MySQL Binlog

修改 MySQL 配置文件（my.cnf 或 my.ini）：

```ini
[mysqld]
server-id = 1
log-bin = mysql-bin
binlog-format = ROW
binlog-row-image = FULL
```

重启 MySQL 服务。

### 步骤 2：验证 Binlog 启用

```sql
-- 检查 Binlog 是否启用
SHOW VARIABLES LIKE 'log_bin';

-- 查看当前 Binlog 状态
SHOW MASTER STATUS;

-- 查看 Binlog 文件列表
SHOW BINARY LOGS;
```

### 步骤 3：运行程序

```bash
cd D:\mysql-binlog-tracker
npm install
npm start
```

访问 http://localhost:3001

### 步骤 4：连接和查询

1. 输入数据库连接信息（主机、端口、用户名、密码）
2. 点击「服务器状态」查看 Binlog 是否启用
3. 点击「获取文件列表」查看可用的 Binlog 文件
4. 选择文件并点击「查询 Binlog」查看事件

## 事件类型说明

| 事件类型 | 颜色 | 说明 |
|--------|-----|------|
| Query | 绿色 | SQL 查询语句（包括 INSERT/UPDATE/DELETE/CREATE 等） |
| Write_rows | 蓝色 | 写入数据（INSERT） |
| Update_rows | 黄色 | 更新数据（UPDATE） |
| Delete_rows | 红色 | 删除数据（DELETE） |
| Rotate | 灰色 | Binlog 文件切换 |

## 快速命令

```bash
# 启动服务
cd D:\mysql-binlog-tracker
node binlog-server.js

# 查看项目文件
dir D:\mysql-binlog-tracker
```

## 注意事项

⚠️ **权限要求**

- 用户需要有 REPLICATION SLAVE 或 SUPER 权限
- 用户需要有 SELECT 权限执行相关 SHOW 命令

⚠️ **Binlog 格式建议**

- 推荐使用 **ROW 格式**（最详细）
- STATEMENT 格式也支持，但信息较少
- MIXED 格式也可以使用

⚠️ **两个项目互不干扰**

- 原项目继续运行在 3000 端口
- 新项目独立运行在 3001 端口
- 可以同时使用，互不影响

## 常见问题

**Q: 查询不到 Binlog 事件？**

A: 检查以下几点：
1. 确认 MySQL Binlog 已启用
2. 确认有执行过一些数据变更操作
3. 尝试查看多个 Binlog 文件

**Q: 可以同时运行原程序和这个新程序吗？**

A: 可以！它们运行在不同的端口（3000 vs 3001），互不影响。

**Q: 如何知道哪个更适合？**

- 如果查询最近的 SQL 执行历史 → 使用原项目（Performance Schema）
- 如果查询完整的数据变更历史 → 使用新项目（Binlog）

## 启动成功标志

```
========================================
   MySQL Binlog 数据变更追踪工具
========================================

服务器地址: http://localhost:3001

API 接口:
  POST /api/connect        - 连接数据库
  GET  /api/status         - 获取状态
  POST /api/query-binlog  - 查询Binlog
  GET  /api/binlog-files  - 文件列表
  GET  /api/server-status - 服务器状态
```

---

**项目创建完成！**
