# Role Studio｜项目全貌

这是快速恢复上下文的索引，不替代专项说明或源码。以当前分支、实际实现和 [STATUS.md](STATUS.md) 为基准。既有 [根 README](../README.md) 包含原图库/Web/ComfyUI 项目背景；其中早期功能范围并非安卓版最新状态。

## 定位与边界

面向个人创作的视觉工作台：在 Android 端使用本人可用的云端模型，将参考资源、提示词、人物资产、形体与常用机位、编辑历史及生成成果组织起来。当前目标是可自主使用、结果可验收和稳定覆盖升级，不预设通用 SaaS 或商用实时生图服务。实际模型可用性与收费属于厂商账户能力，静态下拉目录不是实时账户权限证明。

现有四个合成台职责来自 [工作区定义](../src/lib/androidWorkspace.ts)：

| 模块 | 职责 | 源码入口/资料 |
|---|---|---|
| 合成台 1 | 身份、服饰、姿势等参考分工，自由合成及局部编辑 | [studio](../src/routes/studio.tsx)，[Android 个人版](ANDROID-PERSONAL-APP.md) |
| 人物资产管理 | 长期身份/造型母版、版本、侧背局部参考与人工验收；外部保存只打开任务表单 | [characters](../src/routes/characters.tsx)，[设计与回归](ROLE-STUDIO-ASSET-MANAGEMENT-DESIGN.md) |
| 合成台 2 | 以已验收人物母版/版本为基准，选择要改变的属性；提示词 Agent 记录优化与评价 | [studio2](../src/routes/studio2.tsx)，[人物资产](ANDROID-FIXED-CHARACTER.md)，[Agent 组件](../src/components/studio/Studio2PromptAgent.tsx) |
| 合成台 3 | 角色卡、三视图（造型母版或背影完整性补全，可选画风、背面校正）、指定角度修订、手动收录母版、已验收视角本地排版 | [studio3](../src/routes/studio3.tsx)，[三视图专项说明](ANDROID-STUDIO3.md)，[单视角编辑](../src/components/studio/Studio3ViewEdit.tsx) |
| 合成台 4 | 通用文字生图、附加参考图、画风与自定义模板 | [studio4](../src/routes/studio4.tsx)，[画风模板库](role-studio-style-library.md) |
| 成果与资源 | 本机历史、资源收藏、人物版本和选定的展示图 | [results](../src/routes/results.tsx)，[素材包](ANDROID-GALLERY-PACK.md) |
| 远程备份 | 私人备份及恢复工作流，不等同公开作品展 | [远程结果备份](ANDROID-REMOTE-BACKUP.md)，[备份实现](../src/lib/androidBackup.ts) |
| 公开作品展 | 仅手动发布选定成图，上传/展示/撤下；独立 Worker、私有 R2、D1 与 Pages 前端 | [gallery/README](../gallery/README.md)，[Android 发布组件](../src/components/studio/AndroidGalleryPublication.tsx) |

上表是功能索引，不保证未显露的几何可以锁定，也不证明每个功能均完成真机或真实模型验收。旧专项文档中“第一版/测试预览”描述需与最新源码对照，尤其是多视角收录、历史及签名发布。

## 架构与维护入口

- React/TypeScript/Vite 前端在 `src/`；Android 专属构建 [vite.android.config.ts](../vite.android.config.ts)；原生 Capacitor 源码在 `mobile/android/native/`，不要手改生成后的 Android 工程来替代源码。桥接在 [androidStudio.ts](../src/lib/androidStudio.ts)。
- SDK 与签名：[Android 壳工程](../mobile/android/README.md)、[个人签名](ANDROID-PERSONAL-SIGNING.md)。实际构建/发布权威入口是 [Android CI](../.github/workflows/android-preview.yml)、[更新说明](ANDROID-UPDATES.md)；早期“仅预览、无 Release”的说明不适用于已签名自动发布的分支。
- 原始 Web/ComfyUI 项目和 [Harness](../harness/README.md) 继续独立存在；除本次需求必要，不联动改其应用、数据或部署。
- `gallery/` 是独立作品展接口及展示前端，与 APK 下载 Worker 无关。其 [部署脚本](../.github/workflows/gallery-pages-deploy.yml) 需先检查当前 Pages 项目和现有 APP 地址，不能盲目重复创建或关闭旧地址。
- 工程知识更新见 [KNOWLEDGE.md](KNOWLEDGE.md)，版本状态及实际验收见 [STATUS.md](STATUS.md)。已确认设计、实施边界与回归清单见 [人物资产管理独立化设计](ROLE-STUDIO-ASSET-MANAGEMENT-DESIGN.md)，以实际源码和测试状态判断已实施能力。素材来源/授权、模型实验及数据隐私/费用的证据分别保持其边界，不用一个来源证明另一项。

## 近期工作优先级

稳定已有功能、备份与覆盖升级；在授权范围完成中性展示域名的链路；三至五次真实开发任务验证知识继承、回归测试和交接。仅把成熟且反复使用的操作封装成脚本或 Skill。不先开发新平台，不为使用现有 APP 而强行集成未经验证的视觉研究。
