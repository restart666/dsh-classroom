# 更新日志

本项目遵循[语义化版本](https://semver.org/lang/zh-CN/)。日期为 ISO 8601。

## [0.2.0] — 2026-12-26

首个公开版本；面向 GitHub 与 npm 发布，运行时行为已在 DSH `0.3.0-rc.3` 上验证。

### 新增

- 通用的**共学讲堂**：当前工作区里的独立课程书库，支持自编课程、阶段、概念、多页白板、随堂题与按证据更新的学习地图。
- 十个供 AI 调用的工具：`classroom_course`、`lesson_outline`、`lesson_page`、`classroom_quiz`、`classroom_read`、`classroom_progress`，以及兼容电机的 `motor_lab`、`motor_whiteboard`、`motor_quiz`、`motor_progress`。
- 十种白板块：导入、单公式、公式组、要点、步骤、提示框、左右对比、小注、代码、表格。代码保留缩进；公式支持下标/上标等排版。
- 学习者「你的粉笔」文字便签独立存储，AI 重写当前页不删除；`classroom_read` 回传原话。
- 真实的浏览历史：后退/前进恢复之前页面；上一页/下一页按教学顺序；地图页列表和概念节点可直达；新导航截断前进分支。
- 自编课多页编辑：新增、修订自己的旧页并保留题；删除自编课；坏文件回退；整库保存/恢复。
- 插件元数据：中英双语标题/简介、详情路径、原创 SVG 图标、验证过的 `engines.dsh` 范围、打包白名单与 CI。
- 独立的 MIT 许可证、隐私说明、安全策略、贡献指南与发布手册。

### 保留并验收

- 内置《直流电机》课：6 幕、15 个概念、四模式实时实验台（电机剖面、稳态特性、动态响应、选型体检）。
- 电机课迁移为多页可回访：`motor_whiteboard.show` 追加一页，不再覆盖旧页；旧对话别名继续可用。
- 26 项原有自动测试与新增公开发布检查；Windows + Node 24 的真实 DSH 界面已验收多页白板、代码高亮、表格、随堂题作答与回读、便签、书架切换、历史来回和地图跳转。

### 更名与迁移

- 公开包名与 Host/Client 模块 id 从内部 Demo 的 `@local/dsh-motor-studio` 改为 `dsh-classroom`。
- 右栏路由从 `/dc-motor-studio` 改为 `/dsh-classroom`；侧栏类型/键改为 `classroom`；教学提示 section 改为 `classroom:teaching`。
- 工作区状态目录改为 `.dsh-classroom/studio.json`，最近工作区指针改为 `~/.dsh/classroom/last-workspace.txt`。内部 Demo 的旧书库不会自动迁移；需要保留的样课请在新书库中重写，或自行复制旧 JSON 后检查。
- 工具名中的 `motor_*` 为兼容保留，不是只支持电机；通用新课程应直接用 `classroom_*` 与 `lesson_*`。
