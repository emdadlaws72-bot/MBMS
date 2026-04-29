# 快速使用指南

## 访问地址

**新程序（Binlog 追踪）**：http://localhost:3001

**原程序（SQL 监控）**：http://localhost:3000

## 两个项目的区别

### 新项目 - D:\mysql-binlog-tracker（推荐！）
- 通过 MySQL Binlog 追踪数据变更
- 数据持久保存，可查询完整历史
- 支持按 INSERT/UPDATE/DELETE 分类查看
- 适合查询历史写入操作
- 端口：3001

### 原项目 - D:\mysql-sql-monitor
- 通过 Performance Schema 查询 SQL 历史
- 数据可能会过期/被覆盖
- 适合查询最近执行的 SQL
- 端口：3000

## 快速启动

```bash
# 新项目已经在运行中
# 浏览器访问 http://localhost:3001
```

## 功能说明

### 1. 连接数据库
- 点击「连接」按钮，输入 MySQL 连接信息
- 主机：localhost（或你的 MySQL 主机）
- 端口：3306
- 用户名：root（或其他有权限的用户）
- 密码：你的 MySQL 密码
- 数据库：可选，指定要连接的数据库

### 2. 查询 Binlog 事件
- 「查询 Binlog」：显示原始 Binlog 事件列表
- 「解析并分类查看」：按类型分类显示（推荐！）
- 「查询数据变更」：只显示数据修改事件

### 3. 分类查看功能（新增！）
- 点击「解析并分类查看」按钮
- 自动按类型分类：
  - **插入**（INSERT）- 绿色
  - **更新**（UPDATE）- 黄色
  - **删除**（DELETE）- 红色
  - **创建**（CREATE）- 蓝色
  - **修改**（ALTER）- 青色
  - **删除**（DROP）- 深灰
  - **事务**（Transaction）- 灰色
  - **其他**（Other）- 浅灰

### 4. 表名筛选
- 在「表名筛选」框中输入表名前缀
- 例如：`o_origin_out_order`
- 点击任意查询按钮，只显示该表的事件

### 5. 获取 Binlog 文件
- 点击「获取文件列表」
- 点击「查看」按钮查看特定文件的内容

### 6. 服务器状态
- 点击「服务器状态」查看 Binlog 配置

## 查询特定表的修改

### 方法 1：使用表名筛选
1. 在「表名筛选」框中输入：`o_origin_out_order`
2. 点击「解析并分类查看」按钮

### 方法 2：使用文件列表
1. 点击「获取文件列表」
2. 点击某个文件的「查看」按钮
3. 输入表名筛选

## Binlog 事件类型

| 事件类型 | 含义 | 颜色 |
|---------|------|------|
| Query | SQL 查询（INSERT/UPDATE/DELETE） | 绿色 |
| Write_rows | 数据写入（INSERT） | 蓝色 |
| Update_rows | 数据更新（UPDATE） | 黄色 |
| Delete_rows | 数据删除（DELETE） | 红色 |
| Rotate | Binlog 文件切换 | 灰色 |

## MySQL Binlog 配置

如果还没有启用 Binlog，需要：

### 方式 1：临时启用（不推荐）
```sql
SET GLOBAL log_bin = 'ON';
SET GLOBAL binlog_format = 'ROW';
```

### 方式 2：永久启用（推荐）
编辑 `my.ini` 或 `my.cnf` 文件：
```ini
[mysqld]
server-id = 1
log-bin = mysql-bin
binlog-format = ROW
```

重启 MySQL。

## 测试步骤

1. 访问 http://localhost:3001
2. 输入数据库连接信息并连接
3. 点击「服务器状态」查看 Binlog 是否启用
4. 执行一些 INSERT/UPDATE/DELETE 操作
5. 点击「获取文件列表」查看 Binlog 文件
6. **点击「解析并分类查看」** - 按类型分类显示（推荐）
7. 可以在左侧导航点击不同分类快速跳转

## 权限要求

需要以下权限：
- REPLICATION SLAVE 或 SUPER 权限
- SELECT 权限（用于执行 SHOW 命令）

## 问题排查

**问题：看不到 Binlog 文件？**

解决方案：执行以下命令检查：
```sql
SHOW VARIABLES LIKE 'log_bin';
SHOW BINARY LOGS;
```

**问题：看不到数据变更？**

解决方案：
1. 确保有实际执行 INSERT/UPDATE/DELETE 操作
2. 检查 Binlog 格式，建议使用 ROW 格式
3. 查看多个 Binlog 文件

**问题：连接不上数据库？**

解决方案：
1. 检查用户名、密码是否正确
2. 确认 MySQL 服务正在运行
3. 检查端口 3306 是否可访问
4. 确认允许远程连接（bind-address = 0.0.0.0）

---

**新项目已完成！开始使用吧！**
