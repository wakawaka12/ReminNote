# ReminNote 安全说明

本文档说明 ReminNote v2.5.0 的安全边界、凭据保护机制与漏洞报告方式。

## 核心安全架构

### 1. Electron 桌面端
- 全部 `BrowserWindow` 启用 `contextIsolation: true`、`sandbox: true`、`nodeIntegration: false`。
- 主进程全局拦截新窗口弹出（`setWindowOpenHandler` 一律拒绝）与非本地导航（`will-navigate`）。
- 渲染进程配置严格 `Content-Security-Policy`（含 `object-src 'none'; base-uri 'self'; frame-ancestors 'none'`）。
- 自定义协议 `remin-asset://` 执行 `decodeURIComponent` 异常处理、扩展名白名单、`realpathSync` 目录包含性（防软链接/路径穿越逃逸）以及 `X-Content-Type-Options: nosniff`。
- 本地 HTTP Bridge 仅监听 `127.0.0.1`，使用 `timingSafeEqual` 校验 Bearer Token。

### 2. 敏感凭据保护
- **Windows 桌面端**：`bangumiToken`、`localBridgeToken`、`cloudSyncToken`、`cloudSyncWebdavPassword` 均通过 Electron `safeStorage`（Windows DPAPI）加密存储，且仅主窗口接收完整状态，其他辅助窗口（悬浮球/侧边栏/桌宠）全部脱敏。
- **Android 移动端**：上述凭据存储于 `AndroidKeyStore` 派生的 `AES-256-GCM` 加密 SharedPreferences，不留明文于 WebView IndexedDB。
- **最小化同步范围**：`bangumiToken` 严格排除在跨端同步白名单之外，仅保存在本机设备。

### 3. 网络传输与 Android 安全策略
- 所有公网同步地址与自定义反代地址强制使用 `https://`；桌面端允许 `localhost`、`127.*`、`::1`、`*.local` 及私有局域网 IP 使用 `http://`（便于家庭 NAS WebDAV）。
- Android 启用 `allowBackup="false"`、收窄 `FileProvider` 暴露路径，并通过 `network_security_config.xml` 默认禁止明文 HTTP（仅对 `localhost`、`127.0.0.1`、`*.local` 放开明文 HTTP；私有 IP 仍须使用 HTTPS）。
- 所有上传/下载附件与封面均执行体积上限与图片魔数（PNG / JPEG / WEBP / GIF）校验，Markdown 归档链接仅允许 `http://` / `https://` 协议。
- 移动端原生 HTTP 桥拦截云厂商元数据与链路本地/未指定/IPv6 ULA 地址（如 `169.254.*`、`::ffff:169.254.*`、`0.0.0.0`、`fe80:*`、`fc00::/7`），并在 OkHttp `Dns` 层二次校验解析结果以防 DNS Rebinding 与重定向绕过。

### 4. 可选 `sync-server` 自建服务端
- `SYNC_TOKEN` 强要求至少 16 位字符，服务端采用 SHA-256 定长化 + `timingSafeEqual` 校验。
- 内置按 IP 限流（`ipHits` 硬上限 2000 条防内存耗尽；仅在 `SYNC_TRUST_PROXY=1` 可信反代模式下读取 `X-Forwarded-For`）。
- 同步单次请求限制实体总数（5000），并对客户端上报时间戳做未来偏移钳位（最多 +5 分钟）。
- 附件目录支持磁盘总配额（默认 200 MB，超限时自动清理未引用孤儿文件，仍超限返回 HTTP `507`）。

## 开源与防泄漏门禁

- 严禁将 `.env*`、`data/`、`*.sqlite`、`endpoints.json`、`keystore.properties` 或个人令牌提交至 Git 仓库。
- 公开构建与同步前自动执行 `pnpm check:public` 门禁脚本，并在 GitHub Actions CI 中强制校验。

## 报告安全问题

如发现可能影响凭据安全、未授权访问、数据损坏或远程代码执行的漏洞，请勿在公开 Issue 披露细节：
- 优先使用 GitHub 私有漏洞报告（Private Vulnerability Reporting）；
- 报告时请提供受影响版本、最小复现步骤与影响范围，并务必剔除真实 Token、域名或个人数据。
- 若凭据已意外暴露，请立即在对应服务中吊销并轮换密钥。
