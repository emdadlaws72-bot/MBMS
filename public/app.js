class BinlogTracker {
    constructor() {
        this.connected = false;
        this.currentSSE = null;
        this.eventCount = 0;
        this.stats = {
            insert: 0,
            update: 0,
            delete: 0,
            create: 0,
            alter: 0,
            drop: 0,
            transaction: 0,
            other: 0
        };
        this.tables = new Set();
        this.sessionId = null;
        this.totalPages = 0;
        this.eventTypes = {
            insert: 'fa-plus-circle text-success',
            update: 'fa-edit text-warning',
            delete: 'fa-trash text-danger',
            create: 'fa-file-alt text-primary',
            alter: 'fa-cogs text-info',
            drop: 'fa-times-circle text-dark',
            transaction: 'fa-exchange-alt text-secondary',
            other: 'fa-question-circle text-muted'
        };
        this.eventBgColors = {
            insert: 'bg-success',
            update: 'bg-warning',
            delete: 'bg-danger',
            create: 'bg-primary',
            alter: 'bg-info',
            drop: 'bg-dark',
            transaction: 'bg-secondary',
            other: 'bg-light'
        };
        this.eventNames = {
            insert: '插入',
            update: '更新',
            delete: '删除',
            create: '创建',
            alter: '修改',
            drop: '删除表',
            transaction: '事务',
            other: '其他'
        };
        this.init();
    }

    init() {
        this.bindEvents();
        this.checkConnectionStatus();
    }

    bindEvents() {
        const bind = (id, handler) => {
            const el = document.getElementById(id);
            if (el) el.addEventListener('click', handler.bind(this));
        };

        bind('connectBtn', this.showConnectionForm);
        bind('disconnectBtn', this.disconnect);
        bind('cancelConnectBtn', this.hideConnectionForm);
        document.getElementById('connectForm').addEventListener('submit', (e) => this.handleConnection(e));
        bind('parseStreamBtn', this.parseStream);
        bind('getBinlogFilesBtn', this.getBinlogFiles);
        bind('stopParsingBtn', this.stopParsing);
        bind('clearResultsBtn', this.clearResults);
    }

    async checkConnectionStatus() {
        try {
            const response = await fetch('/api/status');
            const data = await response.json();

            if (data.success) {
                this.connected = data.data.connected;
                this.updateStatus();
                if (this.connected) {
                    this.showQueryConfig();
                }
            }
        } catch (error) {
            console.error('检查连接状态失败:', error);
        }
    }

    showConnectionForm() {
        document.getElementById('connectionForm').classList.remove('d-none');
    }

    hideConnectionForm() {
        document.getElementById('connectionForm').classList.add('d-none');
    }

    async handleConnection(e) {
        e.preventDefault();

        const host = document.getElementById('host').value;
        const port = parseInt(document.getElementById('port').value);
        const username = document.getElementById('username').value;
        const password = document.getElementById('password').value;
        const database = document.getElementById('database').value;

        try {
            const response = await fetch('/api/connect', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({ host, port, username, password, database })
            });

            const data = await response.json();

            if (data.success) {
                this.connected = true;
                this.updateStatus();
                this.showQueryConfig();
                this.hideConnectionForm();
                this.showSuccess('数据库连接成功');
            } else {
                this.showError(data.message);
            }
        } catch (error) {
            console.error('连接失败:', error);
            this.showError('连接过程中发生错误');
        }
    }

    async disconnect() {
        this.stopParsing();

        try {
            await fetch('/api/disconnect', {
                method: 'POST'
            });

            this.connected = false;
            this.updateStatus();
            this.hideQueryConfig();
            this.hideResults();
            this.clearStats();
            this.showSuccess('已断开连接');
        } catch (error) {
            console.error('断开连接失败:', error);
            this.showError('断开连接过程中发生错误');
        }
    }

    updateStatus() {
        const connectionStatus = document.getElementById('connectionStatus');
        const parseStatus = document.getElementById('parseStatus');

        if (this.connected) {
            connectionStatus.className = 'connection-status status-connected';
            connectionStatus.innerHTML = '<i class="fas fa-check-circle me-1"></i>已连接';
            document.getElementById('disconnectBtn').removeAttribute('disabled');
        } else {
            connectionStatus.className = 'connection-status status-disconnected';
            connectionStatus.innerHTML = '<i class="fas fa-times-circle me-1"></i>未连接';
            document.getElementById('disconnectBtn').setAttribute('disabled', 'disabled');
        }

        parseStatus.className = 'connection-status status-tracking';
        parseStatus.innerHTML = '<i class="fas fa-play-circle me-1"></i>准备就绪';
    }

    showQueryConfig() {
        document.getElementById('queryConfig').classList.remove('d-none');
    }

    hideQueryConfig() {
        document.getElementById('queryConfig').classList.add('d-none');
    }

    hideResults() {
        const cr = document.getElementById('categoryResults');
        const ss = document.getElementById('serverStatus');
        if (cr) cr.classList.add('d-none');
        if (ss) ss.classList.add('d-none');
    }

    showResults() {
        document.getElementById('categoryResults').classList.remove('d-none');
        document.getElementById('serverStatus').classList.add('d-none');
    }

    showCategoricalResults() {
        this.showResults();
    }

    async parseStream() {
        const binlogFile = document.getElementById('binlogFile').value.trim();
        const tableFilter = document.getElementById('tableFilter').value.trim();
        const database = document.getElementById('database').value.trim();
        const startTime = document.getElementById('startTime').value;
        const endTime = document.getElementById('endTime').value;
        const operationType = document.getElementById('operationType').value;

        if (!binlogFile) {
            this.showError('请先选择 Binlog 文件');
            return;
        }

        this.clearStats();
        this.eventCount = 0;
        this.tables.clear();
        this.showCategoricalResults();
        document.getElementById('categoryLoadingIndicator').classList.remove('d-none');
        document.getElementById('categoryResultsContainer').innerHTML = '';
        document.getElementById('parseStreamBtn').setAttribute('disabled', 'disabled');
        document.getElementById('stopParsingBtn').removeAttribute('disabled');
        document.getElementById('parseStatus').className = 'connection-status status-tracking';
        document.getElementById('parseStatus').innerHTML = '<i class="fas fa-spinner fa-spin me-1"></i>解析中...';

        let url = `/api/parse-stream?binlogFile=${encodeURIComponent(binlogFile)}`;
        if (database) url += `&database=${encodeURIComponent(database)}`;
        if (tableFilter) url += `&tableFilter=${encodeURIComponent(tableFilter)}`;
        if (startTime) url += `&startTime=${encodeURIComponent(startTime)}`;
        if (endTime) url += `&endTime=${encodeURIComponent(endTime)}`;
        if (operationType && operationType !== 'all') url += `&operationType=${encodeURIComponent(operationType)}`;

        this.currentSSE = new EventSource(url);

        this.currentSSE.onopen = () => console.log('SSE 连接已打开');
        this.currentSSE.onmessage = (event) => this.handleStreamMessage(event);
        this.currentSSE.onerror = (error) => {
            console.error('SSE 错误:', error);
            this.currentSSE.close();
            this.currentSSE = null;
            document.getElementById('parseStreamBtn').removeAttribute('disabled');
            document.getElementById('stopParsingBtn').setAttribute('disabled', 'disabled');
            document.getElementById('categoryLoadingIndicator').classList.add('d-none');
            document.getElementById('parseStatus').className = 'connection-status status-tracking';
            document.getElementById('parseStatus').innerHTML = '<i class="fas fa-play-circle me-1"></i>准备就绪';
        };
    }

    handleStreamMessage(event) {
        try {
            const data = JSON.parse(event.data);

            switch (data.type) {
                case 'start':
                    this.appendMessage(data.message, 'info');
                    break;

                case 'event':
                    this.eventCount++;
                    const eventData = data.data;
                    this.stats[eventData.type] = (this.stats[eventData.type] || 0) + 1;
                    if (eventData.table) this.tables.add(eventData.table);
                    this.appendEvent(eventData);
                    this.updateStats();
                    break;

                case 'end':
                    this.appendMessage(`解析完成，共解析 ${data.count} 条事件`, 'success');
                    this.totalPages = data.pages;
                    this.sessionId = data.sessionId;
                    this.currentSSE.close();
                    this.currentSSE = null;
                    document.getElementById('parseStreamBtn').removeAttribute('disabled');
                    document.getElementById('stopParsingBtn').setAttribute('disabled', 'disabled');
                    document.getElementById('categoryLoadingIndicator').classList.add('d-none');
                    document.getElementById('parseStatus').className = 'connection-status status-tracking';
                    document.getElementById('parseStatus').innerHTML = `<i class="fas fa-check-circle me-1"></i>完成 (${this.eventCount}条)`;
                    break;

                case 'error':
                    this.appendMessage(data.message, 'danger');
                    this.currentSSE.close();
                    this.currentSSE = null;
                    document.getElementById('parseStreamBtn').removeAttribute('disabled');
                    document.getElementById('stopParsingBtn').setAttribute('disabled', 'disabled');
                    document.getElementById('categoryLoadingIndicator').classList.add('d-none');
                    document.getElementById('parseStatus').className = 'connection-status status-tracking';
                    document.getElementById('parseStatus').innerHTML = '<i class="fas fa-exclamation-circle me-1"></i>解析失败';
                    break;

                case 'info':
                    this.appendMessage(data.message, 'info');
                    break;

                case 'progress':
                    console.log(`进度: ${data.slice}/${data.total}`);
                    break;
            }
        } catch (e) {
            console.error('解析 SSE 数据失败:', e);
        }
    }

    appendEvent(eventData) {
        const container = document.getElementById('categoryResultsContainer');
        let eventContainer = container.querySelector('#eventContainer');

        if (!eventContainer) {
            container.innerHTML = `
                <div id="eventContainer">
                    <div class="row">
                        <div class="col-md-3">
                            <div class="card bg-light mb-3 stats-card">
                                <div class="card-body">
                                    <h6 class="card-title text-center mb-3">
                                        <i class="fas fa-chart-pie me-1"></i>
                                        统计信息
                                    </h6>
                                    <div class="text-center mb-4">
                                        <div class="display-4" id="totalEvents">0</div>
                                        <small class="text-muted">事件总数</small>
                                    </div>
                                    <div class="list-group" id="statsList">
                                        <div class="list-group-item d-flex justify-content-between align-items-center">
                                            <span><i class="fas fa-plus-circle text-success me-2"></i>插入</span>
                                            <span class="badge bg-primary rounded-pill" id="stat-insert">0</span>
                                        </div>
                                        <div class="list-group-item d-flex justify-content-between align-items-center">
                                            <span><i class="fas fa-edit text-warning me-2"></i>更新</span>
                                            <span class="badge bg-primary rounded-pill" id="stat-update">0</span>
                                        </div>
                                        <div class="list-group-item d-flex justify-content-between align-items-center">
                                            <span><i class="fas fa-trash text-danger me-2"></i>删除</span>
                                            <span class="badge bg-primary rounded-pill" id="stat-delete">0</span>
                                        </div>
                                        <div class="list-group-item d-flex justify-content-between align-items-center">
                                            <span><i class="fas fa-file-alt text-primary me-2"></i>创建</span>
                                            <span class="badge bg-primary rounded-pill" id="stat-create">0</span>
                                        </div>
                                        <div class="list-group-item d-flex justify-content-between align-items-center">
                                            <span><i class="fas fa-cogs text-info me-2"></i>修改</span>
                                            <span class="badge bg-primary rounded-pill" id="stat-alter">0</span>
                                        </div>
                                        <div class="list-group-item d-flex justify-content-between align-items-center">
                                            <span><i class="fas fa-times-circle text-dark me-2"></i>删除表</span>
                                            <span class="badge bg-primary rounded-pill" id="stat-drop">0</span>
                                        </div>
                                        <div class="list-group-item d-flex justify-content-between align-items-center">
                                            <span><i class="fas fa-exchange-alt text-secondary me-2"></i>事务</span>
                                            <span class="badge bg-primary rounded-pill" id="stat-transaction">0</span>
                                        </div>
                                        <div class="list-group-item d-flex justify-content-between align-items-center">
                                            <span><i class="fas fa-question-circle text-muted me-2"></i>其他</span>
                                            <span class="badge bg-primary rounded-pill" id="stat-other">0</span>
                                        </div>
                                    </div>
                                    <div class="mt-4">
                                        <h6 class="card-title text-center mb-3">
                                            <i class="fas fa-table me-1"></i>
                                            涉及表
                                        </h6>
                                        <div id="tableList" style="max-height: 200px; overflow-y: auto;">
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </div>
                        <div class="col-md-9" id="categoryContainer">
                        </div>
                    </div>
                </div>
            `;
        }

        const categoryDiv = container.querySelector('#categoryContainer');
        let categoryContainer = categoryDiv.querySelector(`#category-${eventData.type}`);

        if (!categoryContainer) {
            const headerClass = this.eventBgColors[eventData.type];
            categoryContainer = document.createElement('div');
            categoryContainer.className = 'card mb-3';
            categoryContainer.id = `category-${eventData.type}`;
            categoryContainer.innerHTML = `
                <div class="card-header ${headerClass} text-white">
                    <h6 class="card-title mb-0">
                        <i class="fas ${this.eventTypes[eventData.type]} me-2"></i>
                        ${this.eventNames[eventData.type]} (<span id="count-${eventData.type}">0</span>)
                    </h6>
                </div>
                <div class="card-body p-2">
                    <div class="table-responsive" style="max-height: 400px;">
                        <table class="table table-striped table-hover query-history-table">
                            <thead class="table-light">
                                <tr>
                                    <th>位置</th>
                                    <th>信息内容</th>
                                    <th>表名</th>
                                </tr>
                            </thead>
                            <tbody id="cat-${eventData.type}-body">
                            </tbody>
                        </table>
                    </div>
                </div>
            `;
            categoryDiv.appendChild(categoryContainer);
        }

        const tbody = document.getElementById(`cat-${eventData.type}-body`);
        const tr = document.createElement('tr');
        const tableCell = eventData.table ? `<code>${eventData.table}</code>` : '<span class="text-muted">N/A</span>';

        tr.innerHTML = `
            <td><strong>${eventData.position}</strong></td>
            <td class="sql-text" style="max-width: 600px;">${this.escapeHtml(eventData.sql || '')}</td>
            <td>${tableCell}</td>
        `;

        tbody.appendChild(tr);
        this.updateStats();
    }

    updateStats() {
        const totalEvents = document.getElementById('totalEvents');
        if (totalEvents) totalEvents.textContent = this.eventCount;

        Object.keys(this.stats).forEach(key => {
            const statEl = document.getElementById(`stat-${key}`);
            const countEl = document.getElementById(`count-${key}`);
            if (statEl) statEl.textContent = this.stats[key];
            if (countEl) countEl.textContent = this.stats[key];
        });

        const tableList = document.getElementById('tableList');
        if (tableList) {
            let tableHtml = '<div class="list-group">';
            Array.from(this.tables).sort().forEach(table => {
                tableHtml += `<div class="list-group-item list-group-item-action p-2"><code class="small">${table}</code></div>`;
            });
            tableHtml += '</div>';
            tableList.innerHTML = tableHtml;
        }
    }

    stopParsing() {
        if (this.currentSSE) {
            this.currentSSE.close();
            this.currentSSE = null;
            document.getElementById('parseStreamBtn').removeAttribute('disabled');
            document.getElementById('stopParsingBtn').setAttribute('disabled', 'disabled');
            document.getElementById('categoryLoadingIndicator').classList.add('d-none');
            document.getElementById('parseStatus').className = 'connection-status status-tracking';
            document.getElementById('parseStatus').innerHTML = '<i class="fas fa-play-circle me-1"></i>准备就绪';
            this.showSuccess('解析已停止');
        }
    }

    clearResults() {
        this.clearStats();
        const crc = document.getElementById('categoryResultsContainer');
        if (crc) crc.innerHTML = '';
    }

    clearStats() {
        this.eventCount = 0;
        this.stats = {
            insert: 0,
            update: 0,
            delete: 0,
            create: 0,
            alter: 0,
            drop: 0,
            transaction: 0,
            other: 0
        };
        this.tables.clear();
    }

    async getBinlogFiles() {
        try {
            const response = await fetch('/api/binlog-files', {
                method: 'GET'
            });

            const data = await response.json();

            if (data.success) {
                this.showBinlogFiles(data.data);
                this.showSuccess(data.message);
            } else {
                this.showError(data.message);
            }
        } catch (error) {
            console.error('获取文件列表失败:', error);
            this.showError('获取文件列表过程中发生错误');
        }
    }

    showBinlogFiles(files) {
        const container = document.getElementById('binlogFilesList');
        document.getElementById('binlogFilesContainer').classList.remove('d-none');
        document.getElementById('serverStatus').classList.add('d-none');
        document.getElementById('categoryResults').classList.add('d-none');

        if (!files || files.length === 0) {
            container.innerHTML = `
                <div class="alert alert-info text-center py-4">
                    <i class="fas fa-info-circle me-2"></i>
                    没有找到 Binlog 文件
                </div>
            `;
            return;
        }

        let html = `
            <h6>Binlog 文件列表 (${files.length} 个文件)</h6>
            <table class="table table-striped">
                <thead>
                    <tr>
                        <th>文件名</th>
                        <th>文件大小</th>
                        <th>操作</th>
                    </tr>
                </thead>
                <tbody>
        `;

        files.forEach(file => {
            const size = file.fileSizeFormatted || this.formatFileSize(file.filesize);

            html += `
                <tr>
                    <td><code>${file.filename}</code></td>
                    <td>${size}</td>
                    <td>
                        <button class="btn btn-sm btn-primary me-1" onclick="tracker.selectFile('${file.filename}')">
                            <i class="fas fa-check"></i> 选择
                        </button>
                    </td>
                </tr>
            `;
        });

        html += `
                </tbody>
            </table>
        `;

        container.innerHTML = html;
    }

    selectFile(filename) {
        document.getElementById('binlogFile').value = filename;
        this.hideResults();
        this.showSuccess(`已选择文件: ${filename}`);
    }

    async getServerStatus() {
        try {
            const response = await fetch('/api/server-status', {
                method: 'GET'
            });

            const data = await response.json();

            if (data.success) {
                this.showServerStatus(data.data);
            } else {
                this.showError(data.message);
            }
        } catch (error) {
            console.error('获取服务器状态失败:', error);
            this.showError('获取服务器状态过程中发生错误');
        }
    }

    showServerStatus(statusData) {
        const container = document.getElementById('statusContainer');
        this.showStatus();

        let html = `
            <div class="row">
                <div class="col-md-6">
                    <h6>Binlog 状态</h6>
                    <table class="table table-striped">
                        <tr><th>Binlog 启用</th><td>${statusData.binlogEnabled ? '<span class="badge bg-success">已启用</span>' : '<span class="badge bg-danger">未启用</span>'}</td></tr>
        `;

        if (statusData.masterStatus) {
            if (statusData.masterStatus.binlogFile) {
                html += `<tr><th>当前文件</th><td><code>${statusData.masterStatus.binlogFile}</code></td></tr>`;
            }
            if (statusData.masterStatus.binlogPosition) {
                html += `<tr><th>当前位置</th><td><strong>${statusData.masterStatus.binlogPosition}</strong></td></tr>`;
            }
        }

        html += `
                    </table>
                </div>
                <div class="col-md-6">
                    <h6>Binlog 变量</h6>
                    <table class="table table-striped">
        `;

        if (statusData.logVariables) {
            Object.keys(statusData.logVariables).forEach(key => {
                html += `
                    <tr>
                        <th>${key}</th>
                        <td><code>${statusData.logVariables[key]}</code></td>
                    </tr>
                `;
            });
        }

        html += `
                    </table>
                </div>
            </div>
        `;

        container.innerHTML = html;
    }

    formatFileSize(bytes) {
        if (!bytes) return '0 B';
        const k = 1024;
        const sizes = ['B', 'KB', 'MB', 'GB'];
        const i = Math.floor(Math.log(bytes) / Math.log(k));
        return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
    }

    escapeHtml(text) {
        if (!text) return '';
        const map = {
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;',
            "'": '&#039;'
        };
        return text.replace(/[&<>"]/g, function(m) { return map[m]; });
    }

    showSuccess(message) {
        const alert = document.createElement('div');
        alert.className = 'alert alert-success alert-dismissible fade show';
        alert.style.position = 'fixed';
        alert.style.top = '20px';
        alert.style.right = '20px';
        alert.style.zIndex = '9999';
        alert.innerHTML = `
            <i class="fas fa-check-circle me-2"></i>
            ${message}
            <button type="button" class="btn-close" data-bs-dismiss="alert" aria-label="Close"></button>
        `;

        document.body.appendChild(alert);

        setTimeout(() => alert.remove(), 3000);
    }

    showError(message) {
        document.getElementById('errorMessage').textContent = message;
        document.getElementById('errorAlert').classList.remove('d-none');

        setTimeout(() => {
            document.getElementById('errorAlert').classList.add('d-none');
        }, 5000);
    }

    appendMessage(msg, type) {
        const container = document.getElementById('categoryResultsContainer');
        const messageDiv = document.createElement('div');
        const alertType = type === 'success' ? 'alert-success' :
                         type === 'danger' ? 'alert-danger' :
                         type === 'warning' ? 'alert-warning' :
                         type === 'info' ? 'alert-info' : 'alert-secondary';

        messageDiv.className = `alert ${alertType} alert-dismissible fade show`;
        messageDiv.innerHTML = `
            <i class="fas fa-${type === 'danger' ? 'exclamation-circle' : 'info-circle'} me-2"></i>
            ${msg}
            <button type="button" class="btn-close" data-bs-dismiss="alert" aria-label="Close"></button>
        `;

        container.appendChild(messageDiv);

        setTimeout(() => {
            try { container.removeChild(messageDiv); } catch (e) {}
        }, 10000);
    }
}

let tracker;
document.addEventListener('DOMContentLoaded', () => {
    tracker = new BinlogTracker();
});
