# MySQL Binlog 数据变更追踪工具

## 项目说明

这是一款通过 MySQL Binlog 读取数据变更的工具，可以追踪所有写入、修改、删除操作。

## 功能特性

- ✅ 实时追踪 Binlog 事件（使用 `SHOW BINLOG EVENTS`
- ✅ 查询 Binlog 文件列表
- ✅ 查看服务器状态信息
- ✅ 显示 Binlog 启用状态检查
- ✅ 支持 Query、Write/Update/Delete Rows 事件
- ✅ Web UI 界面，操作简单

## MySQL Binlog 启用配置

### 1. 检查 Binlog 是否启用

```sql
SHOW VARIABLES LIKE 'log_bin';
```

如果显示 `OFF`，需要启用：

### 2. 启用 Binlog（修改 my.cnf / my.ini）

```ini
[mysqld]
# 启用 Binlog
server-id = 1
log-bin = mysql-bin
binlog-format = ROW  # 建议使用 ROW 格式（最详细）
binlog-row-image = FULL
```

### 3. 重启 MySQL

```bash
# Windows
net stop mysql
net start mysql
```

## 快速启动

```bash
cd D:\mysql-binlog-tracker
npm start
```

访问：http://localhost:3001

## 使用步骤

1. **连接数据库**：输入 MySQL 主机、端口、用户名、密码
2. **查看服务器状态**：检查 Binlog 是否已启用
3. **查询 Binlog**：选择 Binlog 文件和查询历史事件
4. **查看数据变更**：在事件列表中找到 INSERT/UPDATE/DELETE 事件

## 项目结构

```
D:\mysql-binlog-tracker/
├── binlog-server.js  # 服务器主程序
├── package.json    # 项目配置
├── README.md      # 说明文档
└── public/
    ├── index.html  # 界面
    └── app.js       # 前端脚本
```
# MBMS
