const express = require('express');
const mysql = require('mysql2');
const cors = require('cors');
const { spawn, exec } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');

const app = express();
const PORT = process.env.PORT || 3001;

app.use(cors());
app.use(express.json());
app.use(express.static('public'));

let connection = null;
let connected = false;
let mysqlBinlogPath = 'mysqlbinlog';
const SLICE_SIZE = 50 * 1024 * 1024; // 50MB
const PAGE_SIZE = 500; // 500 events per JSON page
const DATA_DIR = path.join(__dirname, 'data');

if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

app.post('/api/connect', (req, res) => {
    const { host, port, username, password, database } = req.body;

    try {
        if (connection) {
            try { connection.end(); } catch (e) {}
        }

        connection = mysql.createConnection({
            host: host || 'localhost',
            port: port || 3306,
            user: username,
            password: password,
            database: database,
            multipleStatements: true
        });

        connection.connect(err => {
            if (err) {
                console.error('连接失败:', err);
                connected = false;
                return res.status(500).json({
                    success: false,
                    message: '数据库连接失败',
                    error: err.message
                });
            }

            connected = true;
            console.log('数据库连接成功');
            res.json({
                success: true,
                message: '数据库连接成功',
                data: { host, port, database }
            });
        });
    } catch (err) {
        console.error('连接异常:', err);
        connected = false;
        res.status(500).json({
            success: false,
            message: '连接过程中发生错误',
            error: err.message
        });
    }
});

app.get('/api/status', (req, res) => {
    res.json({
        success: true,
        message: '当前状态',
        data: { connected: connected, tracking: false }
    });
});

app.get('/api/binlog-files', (req, res) => {
    if (!connected || !connection) {
        return res.status(400).json({
            success: false,
            message: '请先连接到MySQL数据库'
        });
    }

    connection.query('SHOW BINARY LOGS', (err, results) => {
        if (err) {
            console.error('获取 Binlog 文件列表失败:', err);
            return res.status(500).json({
                success: false,
                message: '获取 Binlog 文件列表失败',
                error: err.message
            });
        }

        const files = results.map(row => ({
            filename: row['Log_name'],
            filesize: row['File_size'],
            fileSizeFormatted: formatFileSize(row['File_size'])
        }));

        res.json({
            success: true,
            message: `找到 ${files.length} 个 Binlog 文件`,
            data: files
        });
    });
});

app.get('/api/server-status', (req, res) => {
    if (!connected || !connection) {
        return res.status(400).json({
            success: false,
            message: '请先连接到MySQL数据库'
        });
    }

    const statusData = {};

    connection.query('SHOW MASTER STATUS', (err, results) => {
        if (err) console.error('获取 Master Status 失败:', err);

        let masterStatus = {};
        if (results && results.length > 0) {
            masterStatus = {
                binlogFile: results[0]['File'] || null,
                binlogPosition: results[0]['Position'] || 0
            };
        }
        statusData.masterStatus = masterStatus;

        connection.query('SHOW VARIABLES LIKE "log_bin%"', (err2, logVarResults) => {
            if (err2) console.error('获取 Binlog 变量失败:', err2);

            const logVars = {};
            if (logVarResults) {
                logVarResults.forEach(row => {
                    logVars[row['Variable_name']] = row['Value'];
                });
            }
            statusData.logVariables = logVars;
            statusData.binlogEnabled = logVars['log_bin'] === 'ON';

            connection.query('SHOW VARIABLES LIKE "datadir"', (err3, datadirResults) => {
                if (!err3 && datadirResults && datadirResults.length > 0) {
                    statusData.datadir = datadirResults[0]['Value'];
                }
                res.json({ success: true, message: '服务器状态', data: statusData });
            });
        });
    });
});

app.get('/api/parse-stream', (req, res) => {
    if (!connected || !connection) {
        return res.status(400).json({
            success: false,
            message: '请先连接到MySQL数据库'
        });
    }

    const binlogFile = req.query.binlogFile;
    const database = req.query.database || '';
    const tableFilter = req.query.tableFilter || '';
    const startTime = req.query.startTime || '';
    const endTime = req.query.endTime || '';
    const operationType = req.query.operationType || '';

    if (!binlogFile) {
        return res.status(400).json({
            success: false,
            message: '请提供 Binlog 文件名'
        });
    }

    connection.query('SHOW VARIABLES LIKE "datadir"', async (err, datadirResults) => {
        let datadir = null;
        if (!err && datadirResults && datadirResults.length > 0) {
            datadir = datadirResults[0]['Value'];
        }

        res.setHeader('Content-Type', 'text/event-stream');
        res.setHeader('Cache-Control', 'no-cache');
        res.setHeader('Connection', 'keep-alive');
        res.setHeader('Access-Control-Allow-Origin', '*');

        res.write(`data: ${JSON.stringify({ type: 'start', message: '开始解析' })}\n\n`);

        const sessionId = Date.now().toString();
        const sessionDir = path.join(DATA_DIR, sessionId);
        if (!fs.existsSync(sessionDir)) fs.mkdirSync(sessionDir, { recursive: true });

        let binlogPath = null;
        if (datadir) {
            binlogPath = path.join(datadir, binlogFile);
            if (!fs.existsSync(binlogPath)) binlogPath = null;
        }

        if (!binlogPath) {
            parseWithShowBinlogEvents(binlogFile, tableFilter, operationType, res, sessionDir);
            return;
        }

        const stats = fs.statSync(binlogPath);
        if (stats.size > SLICE_SIZE * 2) {
            res.write(`data: ${JSON.stringify({ type: 'info', message: `检测到大文件: ${formatFileSize(stats.size)}，启动分片解析...` })}\n\n`);
            parseWithSlicing(binlogPath, database, tableFilter, startTime, endTime, operationType, res, sessionDir);
        } else {
            parseDirect(binlogPath, database, tableFilter, startTime, endTime, operationType, res, sessionDir);
        }
    });
});

function parseDirect(binlogPath, database, tableFilter, startTime, endTime, operationType, res, sessionDir) {
    const args = ['--base64-output=decode-rows', '--verbose', binlogPath];
    if (database) args.push(`--database=${database}`);
    if (startTime) args.push(`--start-datetime=${startTime}`);
    if (endTime) args.push(`--stop-datetime=${endTime}`);

    let binlogProcess;
    try {
        binlogProcess = spawn(mysqlBinlogPath, args);
    } catch (e) {
        res.write(`data: ${JSON.stringify({ type: 'error', message: '无法启动mysqlbinlog: ' + e.message })}\n\n`);
        res.end();
        return;
    }

    let eventCount = 0;
    let pageCount = 0;
    let currentPageEvents = [];
    let buffer = '';
    let currentSql = '';
    let currentPosition = null;
    let inStatement = false;
    let lastTable = '';

    binlogProcess.stdout.on('data', (data) => {
        buffer += data.toString();
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
            if (line.startsWith('# at ')) {
                if (currentSql.trim()) {
                    const event = processEvent(currentSql, currentPosition, lastTable, tableFilter, operationType);
                    if (event) {
                        eventCount++;
                        currentPageEvents.push(event);
                        res.write(`data: ${JSON.stringify({ type: 'event', data: event, count: eventCount })}\n\n`);

                        if (currentPageEvents.length >= PAGE_SIZE) {
                            pageCount++;
                            savePage(sessionDir, pageCount, currentPageEvents);
                            currentPageEvents = [];
                        }
                    }
                }
                currentPosition = line.substring(5).trim();
                currentSql = '';
                inStatement = false;
            } else if (line.startsWith('### ')) {
                if (!inStatement) inStatement = true;
                currentSql += line.substring(4) + ' ';

                const tableMatch = line.match(/`([^`]+)`\.`([^`]+)`/);
                if (tableMatch) lastTable = tableMatch[2];
            } else if (!line.startsWith('#') && line.trim() && !line.startsWith('/*!') && !line.startsWith('/*')) {
                if (!inStatement) {
                    currentSql = line;
                    inStatement = true;
                } else {
                    currentSql += ' ' + line;
                }

                const isComplete = line.trim().endsWith(';') ||
                    line.trim().toUpperCase() === 'COMMIT' ||
                    line.trim().toUpperCase() === 'ROLLBACK';

                if (isComplete) {
                    const event = processEvent(currentSql, currentPosition, lastTable, tableFilter, operationType);
                    if (event) {
                        eventCount++;
                        currentPageEvents.push(event);
                        res.write(`data: ${JSON.stringify({ type: 'event', data: event, count: eventCount })}\n\n`);

                        if (currentPageEvents.length >= PAGE_SIZE) {
                            pageCount++;
                            savePage(sessionDir, pageCount, currentPageEvents);
                            currentPageEvents = [];
                        }
                    }
                    currentSql = '';
                    inStatement = false;
                }
            }
        }
    });

    binlogProcess.stderr.on('data', (data) => {
        const errMsg = data.toString();
        if (!errMsg.includes('Warning') && !errMsg.includes('warning')) {
            console.error('mysqlbinlog error:', errMsg);
        }
    });

    binlogProcess.on('close', (code) => {
        if (currentSql.trim()) {
            const event = processEvent(currentSql, currentPosition, lastTable, tableFilter, operationType);
            if (event) {
                eventCount++;
                currentPageEvents.push(event);
                res.write(`data: ${JSON.stringify({ type: 'event', data: event, count: eventCount })}\n\n`);
            }
        }

        if (currentPageEvents.length > 0) {
            pageCount++;
            savePage(sessionDir, pageCount, currentPageEvents);
        }

        res.write(`data: ${JSON.stringify({ type: 'end', message: '解析完成', count: eventCount, sessionId, pages: pageCount })}\n\n`);
        res.end();
    });

    binlogProcess.on('error', (err) => {
        res.write(`data: ${JSON.stringify({ type: 'error', message: err.message })}\n\n`);
        res.end();
    });

    req.on('close', () => {
        if (binlogProcess && !binlogProcess.killed) binlogProcess.kill();
    });
}

function parseWithSlicing(binlogPath, database, tableFilter, startTime, endTime, operationType, res, sessionDir) {
    const sliceDir = path.join(sessionDir, 'slices');
    if (!fs.existsSync(sliceDir)) fs.mkdirSync(sliceDir, { recursive: true });

    let eventCount = 0;
    let pageCount = 0;
    let currentPageEvents = [];

    if (os.platform() === 'win32') {
        res.write(`data: ${JSON.stringify({ type: 'info', message: 'Windows环境，直接流式解析...' })}\n\n`);
        parseDirect(binlogPath, database, tableFilter, startTime, endTime, operationType, res, sessionDir);
        return;
    }

    const splitCmd = `cd "${sliceDir}" && split -b 50M "${binlogPath}" bin_slice_`;

    exec(splitCmd, (splitErr, splitStdout, splitStderr) => {
        if (splitErr) {
            res.write(`data: ${JSON.stringify({ type: 'info', message: '分片工具不可用，直接流式解析...' })}\n\n`);
            parseDirect(binlogPath, database, tableFilter, startTime, endTime, operationType, res, sessionDir);
            return;
        }

        const slices = fs.readdirSync(sliceDir).filter(f => f.startsWith('bin_slice_')).sort();
        res.write(`data: ${JSON.stringify({ type: 'info', message: `已生成 ${slices.length} 个分片，开始解析...` })}\n\n`);

        let sliceIndex = 0;

        function parseNextSlice() {
            if (sliceIndex >= slices.length) {
                if (currentPageEvents.length > 0) {
                    pageCount++;
                    savePage(sessionDir, pageCount, currentPageEvents);
                }

                res.write(`data: ${JSON.stringify({ type: 'end', message: '解析完成', count: eventCount, sessionId, pages: pageCount })}\n\n`);
                res.end();
                return;
            }

            const slicePath = path.join(sliceDir, slices[sliceIndex]);
            sliceIndex++;

            const args = ['--base64-output=decode-rows', '--verbose', slicePath];
            if (database) args.push(`--database=${database}`);
            if (startTime) args.push(`--start-datetime=${startTime}`);
            if (endTime) args.push(`--stop-datetime=${endTime}`);

            const binlogProcess = spawn(mysqlBinlogPath, args);
            let buffer = '';
            let currentSql = '';
            let currentPosition = null;
            let inStatement = false;
            let lastTable = '';

            binlogProcess.stdout.on('data', (data) => {
                buffer += data.toString();
                const lines = buffer.split('\n');
                buffer = lines.pop() || '';

                for (const line of lines) {
                    if (line.startsWith('# at ')) {
                        if (currentSql.trim()) {
                            const event = processEvent(currentSql, currentPosition, lastTable, tableFilter, operationType);
                            if (event) {
                                eventCount++;
                                currentPageEvents.push(event);
                                res.write(`data: ${JSON.stringify({ type: 'event', data: event, count: eventCount })}\n\n`);

                                if (currentPageEvents.length >= PAGE_SIZE) {
                                    pageCount++;
                                    savePage(sessionDir, pageCount, currentPageEvents);
                                    currentPageEvents = [];
                                }
                            }
                        }
                        currentPosition = line.substring(5).trim();
                        currentSql = '';
                        inStatement = false;
                    } else if (line.startsWith('### ')) {
                        if (!inStatement) inStatement = true;
                        currentSql += line.substring(4) + ' ';
                        const tableMatch = line.match(/`([^`]+)`\.`([^`]+)`/);
                        if (tableMatch) lastTable = tableMatch[2];
                    } else if (!line.startsWith('#') && line.trim() && !line.startsWith('/*!') && !line.startsWith('/*')) {
                        if (!inStatement) {
                            currentSql = line;
                            inStatement = true;
                        } else {
                            currentSql += ' ' + line;
                        }

                        const isComplete = line.trim().endsWith(';') ||
                            line.trim().toUpperCase() === 'COMMIT' ||
                            line.trim().toUpperCase() === 'ROLLBACK';

                        if (isComplete) {
                            const event = processEvent(currentSql, currentPosition, lastTable, tableFilter, operationType);
                            if (event) {
                                eventCount++;
                                currentPageEvents.push(event);
                                res.write(`data: ${JSON.stringify({ type: 'event', data: event, count: eventCount })}\n\n`);

                                if (currentPageEvents.length >= PAGE_SIZE) {
                                    pageCount++;
                                    savePage(sessionDir, pageCount, currentPageEvents);
                                    currentPageEvents = [];
                                }
                            }
                            currentSql = '';
                            inStatement = false;
                        }
                    }
                }
            });

            binlogProcess.on('close', () => {
                if (currentSql.trim()) {
                    const event = processEvent(currentSql, currentPosition, lastTable, tableFilter, operationType);
                    if (event) {
                        eventCount++;
                        currentPageEvents.push(event);
                        res.write(`data: ${JSON.stringify({ type: 'event', data: event, count: eventCount })}\n\n`);
                    }
                }
                res.write(`data: ${JSON.stringify({ type: 'progress', slice: sliceIndex, total: slices.length })}\n\n`);
                parseNextSlice();
            });
        }

        parseNextSlice();
    });
}

function parseWithShowBinlogEvents(binlogFile, tableFilter, operationType, res, sessionDir) {
    let eventCount = 0;
    let pageCount = 0;
    let currentPageEvents = [];
    let currentPos = 0;
    const batchSize = 500;

    function parseBatch() {
        let query = `SHOW BINLOG EVENTS IN ?`;
        let params = [binlogFile];

        if (currentPos > 0) {
            query += ` FROM ?`;
            params.push(currentPos);
        }

        query += ` LIMIT ?`;
        params.push(batchSize);

        connection.query(query, params, (err, results) => {
            if (err) {
                res.write(`data: ${JSON.stringify({ type: 'error', message: err.message })}\n\n`);
                res.end();
                return;
            }

            if (results.length === 0) {
                if (currentPageEvents.length > 0) {
                    pageCount++;
                    savePage(sessionDir, pageCount, currentPageEvents);
                }

                res.write(`data: ${JSON.stringify({ type: 'end', message: '解析完成', count: eventCount, sessionId, pages: pageCount })}\n\n`);
                res.end();
                return;
            }

            results.forEach(row => {
                const event = convertShowEvent(row, tableFilter, operationType);
                if (event) {
                    eventCount++;
                    currentPageEvents.push(event);
                    res.write(`data: ${JSON.stringify({ type: 'event', data: event, count: eventCount })}\n\n`);

                    if (currentPageEvents.length >= PAGE_SIZE) {
                        pageCount++;
                        savePage(sessionDir, pageCount, currentPageEvents);
                        currentPageEvents = [];
                    }
                }
            });

            currentPos = results[results.length - 1]['End_log_pos'];
            setTimeout(parseBatch, 10);
        });
    }

    parseBatch();

}

function processEvent(sql, position, table, tableFilter, operationType) {
    const sqlTrimmed = sql.trim();
    if (!sqlTrimmed || sqlTrimmed.startsWith('#') || sqlTrimmed.startsWith('/*!')) return null;

    let eventType = 'other';
    const lowerSql = sqlTrimmed.toLowerCase();

    if (lowerSql.includes('insert')) eventType = 'insert';
    else if (lowerSql.includes('update')) eventType = 'update';
    else if (lowerSql.includes('delete')) eventType = 'delete';
    else if (lowerSql.startsWith('create')) eventType = 'create';
    else if (lowerSql.startsWith('alter')) eventType = 'alter';
    else if (lowerSql.startsWith('drop')) eventType = 'drop';
    else if (lowerSql.startsWith('begin') || lowerSql.startsWith('commit') || lowerSql.startsWith('rollback')) eventType = 'transaction';

    if (operationType && operationType !== 'all') {
        if (eventType !== operationType) return null;
    }

    let foundTable = table || '';
    if (!foundTable) {
        const tableMatch = sqlTrimmed.match(/(?:INTO|FROM|UPDATE|TABLE)\s+`?(\w+)`?/i);
        if (tableMatch) foundTable = tableMatch[1];
    }

    if (tableFilter && foundTable && !foundTable.toLowerCase().includes(tableFilter.toLowerCase())) {
        return null;
    }

    return {
        type: eventType,
        sql: sqlTrimmed,
        table: foundTable,
        position: position || Date.now()
    };
}

function convertShowEvent(row, tableFilter, operationType) {
    const eventType = row['Event_type'];
    const info = row['Info'] || '';
    const lowerInfo = info.toLowerCase();

    let category = 'other';

    if (eventType.includes('Write_rows') || lowerInfo.includes('insert')) category = 'insert';
    else if (eventType.includes('Update_rows') || lowerInfo.includes('update')) category = 'update';
    else if (eventType.includes('Delete_rows') || lowerInfo.includes('delete')) category = 'delete';
    else if (lowerInfo.includes('create')) category = 'create';
    else if (lowerInfo.includes('alter')) category = 'alter';
    else if (lowerInfo.includes('drop')) category = 'drop';
    else if (eventType === 'Xid' || eventType === 'Begin' || lowerInfo.includes('commit') || lowerInfo.includes('rollback')) category = 'transaction';

    if (operationType && operationType !== 'all' && category !== operationType) return null;

    let foundTable = '';
    const tableMatch = info.match(/(?:INTO|FROM|UPDATE|TABLE)\s+`?(\w+)`?/i);
    if (tableMatch) foundTable = tableMatch[1];

    if (tableFilter && foundTable && !foundTable.toLowerCase().includes(tableFilter.toLowerCase())) return null;

    return {
        type: category,
        sql: info,
        table: foundTable,
        position: row['Pos'],
        eventType: eventType
    };
}

function savePage(sessionDir, pageNum, events) {
    const pageFile = path.join(sessionDir, `page_${pageNum}.json`);
    fs.writeFileSync(pageFile, JSON.stringify({ events, count: events.length }));
}

app.get('/api/page/:sessionId/:pageNum', (req, res) => {
    const { sessionId, pageNum } = req.params;
    const pageFile = path.join(DATA_DIR, sessionId, `page_${pageNum}.json`);

    if (fs.existsSync(pageFile)) {
        const data = JSON.parse(fs.readFileSync(pageFile, 'utf8'));
        res.json({ success: true, data });
    } else {
        res.status(404).json({ success: false, message: '页面不存在' });
    }
});

app.post('/api/disconnect', (req, res) => {
    if (connection) {
        try { connection.end(err => {}); } catch (e) {}
        connection = null;
        connected = false;
    }
    res.json({ success: true, message: '数据库连接已断开' });
});

function formatFileSize(bytes) {
    if (!bytes) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
}

app.listen(PORT, () => {
    console.log('========================================');
    console.log('   MySQL Binlog 数据变更追踪工具');
    console.log('========================================');
    console.log('');
    console.log(`服务器地址: http://localhost:${PORT}`);
    console.log('');
    console.log('功能特性:');
    console.log('  - 大文件自动分片 (50MB/片)');
    console.log('  - SSE实时流式推送');
    console.log('  - 结果自动分页存储 (500条/页)');
    console.log('  - 多维度筛选 (库、表、操作类型)');
    console.log('  - 防崩溃、不爆内存');
    console.log('');
});
