# ReminNote Sync Server（可选自建增量同步服务端）

> 无服务器用户可直接使用桌面端与手机端内置的 **WebDAV 同步**（支持坚果云、Nextcloud、Alist、群晖 / 飞牛 NAS 等），无需部署本服务。

## 运行环境
- Node.js 20+（推荐 Node 22+，零外部数据库依赖）

## 环境变量

参考 `.env.example`：

```bash
SYNC_HOST=127.0.0.1
SYNC_PORT=18770
SYNC_DATA_DIR=./data
SYNC_TOKEN=replace-with-a-random-token-at-least-16-chars
SYNC_TRUST_PROXY=1               # 仅在 Nginx 等可信反代后开启
SYNC_CORS_ORIGIN=*               # 公网部署建议收紧为具体来源域名（留 * 仅适合受控/本地调试）
SYNC_MAX_ATTACHMENTS_BYTES=209715200
```

## 启动与测试

```bash
cd sync-server
npm start
node --test test/server.test.mjs
```

## Nginx HTTPS 反向代理示例

```nginx
server {
    listen 443 ssl http2;
    server_name sync.example.com;

    client_max_body_size 20m;

    location / {
        proxy_pass http://127.0.0.1:18770;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```
