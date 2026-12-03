# 用户意见反馈

用户意见反馈为统一入口提供通道探活、反馈提交（支持文字与最多 5 张截图）、本人反馈历史查看、处理结果已读确认及截图鉴权预览能力。接口权威契约见后端[用户需求反馈 API](../../../knowledge-accumulation-be/description/api/feedback.md)与[资源文件 API](../../../knowledge-accumulation-be/description/api/resource.md#读取用户反馈截图)。

## 入口与布局

- **桌面端**：位于工作台顶部右上角用户组件左侧（语言开关与用户组件之间）的圆形信箱按钮（`44×44`，小高度桌面视口 `40×40`），复用 `src/assets/mailbox.webp` 图标；存在未读处理结果时在按钮右上角展示红色计数角标（超过 99 显示 `99+`）。
- **移动端**：位于左侧抽屉底部账户区用户组件右侧（设置按钮左侧），复用同一信箱图标与未读角标。
- **弹窗造型**：点击后在 `<dialog>` 模态层中按需挂载并打开 `FeedbackDialog.vue` 与 `FeedbackPanel.vue`，延续 `contract-service-fe` 的两栏卡片外观（左侧通道状态按钮与反馈列表，右侧新建反馈表单或详情/处理结果与截图预览遮罩）。

## 行为与边界

- **未读角标探测**：工作台挂载、激活以及页面恢复可见且弹窗未打开时，通过 `GET /feedbacks?limit=1&offset=0` 静默获取 `unread_count`；非 401 异常静默忽略，不阻塞工作台或展示误导性错误条。
- **提交与幂等**：提交前通过 `GET /feedbacks/channel-status` 确认当前批次通道是否开启及当前用户是否已提交；无截图时发送 `application/json`，含截图时以 `multipart/form-data` 提交最多 5 张（单张 ≤ 10 MiB）`png`、`jpg`、`jpeg`、`webp` 图片，支持 Ctrl/Cmd + V 剪贴板粘贴。采用两步确认提交与前端幂等 `request_id`（修改草稿或增删附件后自动重置），并在 409 冲突时保留服务端原始 `detail` 提示并刷新通道状态。
- **自动已读与截图鉴权**：打开且选中存在未读结果的反馈时自动调用 `POST /feedbacks/{feedback_id}/read` 同步 `unread_count`，失败保留重试按钮；历史截图通过 `GET /resource/feedbacks/{feedback_id}/files/{file_id}` 携带 `Authorization: Bearer` 拉取 Blob URL，限制单进程内存 LRU 缓存（最多 30 项 / 50 MiB）并在失活或卸载时中止后台请求、释放 Blob URL。
- **身份失效与多语言**：任意反馈接口返回 401 且本地 `access_token` 未被并发更新时，立即向上传递 `authentication-expired` 交由统一认证处理，不在面板内保留失效提示；前端固定文案与本地校验错误支持中英文即时切换，用户输入、后端 `detail` 原文及管理员处理说明保留原文。

## 代码与验证

| 位置 | 职责 |
| --- | --- |
| `src/models/feedback.js` | 常量、响应校验、截图上传校验、本地 ID 生成与 LRU 缓存 |
| `src/services/feedbackApi.js` | 反馈通道、提交、列表/详情、已读确认与截图 Blob 请求 |
| `src/components/FeedbackDialog.vue` | 模态对话框外壳、标题计数、嵌入式操作 Toast 与刷新/关闭控制 |
| `src/components/FeedbackPanel.vue` | 通道按钮、反馈列表、新建表单（含粘贴上传）、详情与截图灯箱 |
| `src/layouts/WorkspaceLayout.vue` | 桌面与移动端入口按钮、未读角标探测、页面上下文与生命周期管理 |

`npm test` 中的 `tests/feedback.test.js` 覆盖模型校验、截图限制、JSON 与 multipart 提交、409/401 处理、资源 MIME 校验及中英文错误切换；真实通道开关、SQLite 持久化与处理结果回传仍需结合运行中的 `knowledge-accumulation-be` 与中间件联调验证。
