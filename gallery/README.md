# Role Studio Gallery / 独立作品展

独立 Cloudflare Worker，使用私有 R2 bucket + D1 + Workers Static Assets。
发布必须使用独立的 32 字节随机 base64url Token。网站公开只读。管理请求不允许来自任意跨域网页；Android 后续应用通过原生 HTTPS 方式调用。请勿使用 Cloudflare 全局 API Key 或生图 Key。

## 本地验证
```
npm ci
npm test
```
测试使用 Cloudflare workerd 本地 R2/D1，随机临时密钥和合成测试像素，不涉及真实账户、素材或账单。可用 `npx wrangler d1 execute role-studio-gallery --local --file schema.sql` 后运行 `npm run dev`。

远端部署前确认 Workers Free、R2 已启用且有可用免费额度（如需激活计费服务先征得同意），新建独立 Standard bucket、D1 数据库，替换 wrangler.jsonc 的本地占位 database_id，应用 schema。不得替换 APK 下载 Worker 或复用其存储。

在 Cloudflare Worker 的 Settings > Variables and Secrets 新增 PUBLISH_TOKEN（Secret），用户自行安全配置，不记录在 Git、聊天或日志。未配置时管理请求失败关闭。图片公开路径只由 Worker 提供：不启用 R2 的 r2.dev/custom domain 公共访问。API 使用 no-store，撤下关闭可见性后删除文件，无法收回他人已保存副本。

## API
- PUT /api/admin/works/{id}: multipart image,title,category,kind；kind=ai 或 test；测试图必须用测试分类。随机唯一 ID，重试同图片同 ID，最多 2 MiB。发布只在对象存储成功后可见。
- GET /api/admin/works/{id}: 返回状态
- PATCH /api/admin/works/{id}: JSON title,category
- DELETE /api/admin/works/{id}: 撤下并删除展示文件；可重试。已撤下的 ID 保留墓碑，重新发布用新 ID。
- GET /api/works?page=1&category=人物
- GET /api/works/{id}/image
管理端 Authorization: Bearer <PUBLISH_TOKEN>。网站不包含任何发布凭证。

配额：最多 1000 项进行中或发布作品，总预留大小不超过 1 GiB，UTC 日最多 50 个新 ID；非账户级账单上限。上线前应核对账号共享其他 Worker、R2 和 D1 用量。
