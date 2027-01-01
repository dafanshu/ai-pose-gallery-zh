# Role Studio Gallery / 独立作品展

独立 Cloudflare Worker，使用私有 R2 bucket + D1 + Workers Static Assets。
发布必须使用独立的 32 字节随机 base64url Token。网站公开只读。管理请求不允许来自任意跨域网页；Android 后续应用通过原生 HTTPS 方式调用。请勿使用 Cloudflare 全局 API Key 或生图 Key。

## 本地验证
```
npm ci
npm test
```
测试使用 Cloudflare workerd 本地 R2/D1，随机临时密钥和合成测试像素，不涉及真实账户、素材或账单。可用 `npx wrangler d1 execute role-studio-gallery --local --file schema.sql` 后运行 `npm run dev`。

浏览器交互回归（需本机可用的 Playwright 与 Chromium，不访问生产接口）：
```
CHROMIUM_PATH=/path/to/chromium node tests/gallery-browser-smoke.mjs
```
也可设置 `PLAYWRIGHT_PATH` 为环境中 Playwright 的安装路径。回归使用本机 HTTP 服务生成不同宽高比的合成图片和按页模拟的列表，验证手机、平板及电脑布局、分页失败重试、去重、分类和预览。

## 公开作品展浏览

- 列表按服务端 `created_at DESC,id DESC` 的由新到旧顺序读取，每次明确点击查看更多才取下一页（24 项）；按 ID 去重，失败重试原页，切换分类从第 1 页开始，旧响应不得覆盖当前分类。
- 瀑布流改用稳定的最短列追加，手机／平板两列、桌面三列，响应式变化列数时才重新分配。现有作品不因加载更多或图片到达换列。API 尚不返回图片尺寸，未下载时保留 3:4 占位，接近可视区才启动懒加载，获知真实比例后仅调整所在列纵向位置，不为测尺寸额外请求。不同列的上下位置可能随图片真实比例微调，DOM 和预览顺序始终与服务端一致，不将其宣称为严格的二维坐标排序。
- 列表为纯图片，无标题、分类或标记占位文字，保留无障碍按钮名称和图片替代文本。作品标题、分类及生成／测试标记放在预览详情，随切换同步更新。
- 预览显示已加载且当前分类内的作品顺序和计数。图片区左滑下一张、右滑上一张、下滑退出；弱滑、斜向动作、多指或取消不触发。保留明确关闭、前后按钮与桌面左右方向键、Esc，首末边界停止，不自动拉取下一页或预取其他预览图；保持图像原比例。既有 AI 生成标记和只读公开边界不变。
- 仅授权时执行独立 Pages 发布流程：[gallery-pages-deploy.yml](../.github/workflows/gallery-pages-deploy.yml) 支持维护分支显式手动触发；界面变更无需 APK 更新，不改 Worker、R2、D1 或费用限额。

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

配额：最多 1000 项进行中或发布作品，累计预留大小（含已撤下作品）不超过 1 GiB，UTC 日最多 50 个新 ID；非账户级账单上限。上线前应核对账号共享其他 Worker、R2 和 D1 用量。

## Android 发布链路及费用限制
Android 新版切换至中性 Pages 域名 https://role-studio-gallery.pages.dev，Pages 通过内部 GALLERY 服务绑定访问原 Worker。首次使用旧版已经保存的发布凭证时，仅接受已知旧绑定并先在新 HTTPS 地址验证额度接口，成功后原子更新本机绑定；失败保留原凭证。仅允许明确确认公开的作品发布。旧公网及预览地址在新链路和 APK 验收后关闭，旧版 APP 须覆盖升级。发布凭证由用户自行生成并保存为后台 Worker 的 PUBLISH_TOKEN Secret，手机配置只使用这一专用随机 Token；Cloudflare 部署 Token、生成 API Key 均不用于发布。手机仅手动确认发布的 JPEG 展示副本、标题与分类发送到云端；不传提示词或原始参考图。展示图限制 1 MiB，添加明确 AI 生成标识。原图、已有隐式标识保留在本机；展示版压缩不能保证原有元数据完整。

后台附加管理接口：GET /api/admin/usage、GET /api/admin/works?page=1；POST /api/admin/works/{id} 与 PATCH 等价，仅修改元数据（适配 Android 原生 HTTP）。删除本地和撤下云端是独立操作，可在成果 → 作品展管理中直接撤下已不存在于本机的作品。成果卡片显示本机对应发布记录：未发布、已发布、已撤下、待确认（上传结果未确认）或状态未知（读取失败）。不为每张卡片自动调用云端接口；通过更多操作主动查询云端状态，发布／撤下确认后刷新本机标记。未发布表示本机没有关联发布记录，不是其他设备、云端所有记录或当前公开状态的保证。

费用防线：R2 存储桶仅由 Worker 私有绑定访问，单图最多 2 MiB，App 展示图最多 1 MiB；累计预留（含撤下记录，为并发安全保守计数）不超过 1 GiB，同一 UTC 日最多 50 个新 ID、200 次 R2 写入、20,000 次实际图片读取。超额直接 429；超过累计预留额度需要另行核对实际存储再安全回收。每日计数操作本身占用 D1 免费额度。不要开启 Workers Paid，不使用付费图片转换、AI API 或付费域名。R2 是用量计费，账号其他项目、密钥泄露或绕过本服务的直接账号调用仍可能产生账单，应用级限制不是账号级硬性封顶。
