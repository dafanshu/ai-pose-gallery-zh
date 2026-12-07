# 安卓公开更新

安卓包继续在 GitHub Actions 生成、签名并通过 GitHub Releases 发布。每个版本仍使用独立预发布标签 `role-studio-android-v<versionCode>`，不修改 Harness 发布或 Latest 标记。Cloudflare 只做公开静态分发，不放签名密钥、图库或历史记录，不需要 R2。

新版 App 的「厂商连接设置 → 检查更新」直接读取
[Cloudflare 更新清单](https://role-studio-download.1091246874.workers.dev/update.json)，
通过清单里的 `versionCode` 从同一地址下载对应的 APK，不请求 GitHub API。
App 不跟随下载重定向，不安装不高于当前版本的包；仍检查大小、SHA-256、包名、版本和与当前安装匹配的签名。
若手机装的还是旧版，先从 Cloudflare 或 GitHub 手动下载并覆盖安装首个接入 Cloudflare 的同签名版本，不要卸载。安装由 Android 系统确认。

## 启用自动同步

1. 在 Cloudflare 为已存在的 `role-studio-download` Worker 建立部署令牌。按[官方权限说明](https://developers.cloudflare.com/workers/authorization/)只授予该 Worker 的 Editor 权限；若界面只能按产品授权，使用限制于该账户的 Workers Editor 权限。不要使用 Global API Key。
2. 到 GitHub 仓库 **Settings → Secrets and variables → Actions**：在 **Secrets** 保存 `ROLE_STUDIO_CLOUDFLARE_API_TOKEN`，在 **Variables** 保存 `ROLE_STUDIO_CLOUDFLARE_ACCOUNT_ID`（Cloudflare 的 32 位账户 ID，不是 workers.dev 子域名）。不要把令牌放进聊天、源码或变量。
3. 下一次正常发布由现有工作流同步 APK 和清单；两项未配置时保留 GitHub 发布，但不自动更新 Cloudflare。确认工作流显示 Cloudflare update verified，再用手机从 Cloudflare 覆盖安装。下一次发布更高版本后，在 App 内验证检查、下载并交给系统安装器。

镜像成功时继续保留此前清单对应的 APK，避免刚检查到旧清单的手机立即失去下载地址。镜像失败时 GitHub 已发布的包仍可手动下载；修正配置后可重跑该工作流，不会覆盖已有的 GitHub 发布附件或把 Cloudflare 回退到更早版本。
