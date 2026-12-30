# 架构与维护说明

## 总览

`dsh-classroom` 是一个单包 DSH bundle：一个 Host 入口、一个很薄的 Web 客户端入口，以及同一份 `lib/` 状态与计算代码。

```text
DSH conversation / model
   │ calls 10 tools
   ▼
Host entry index.js ───────────────┐
   │ defineTool → text snapshots   │ reads/writes per-workspace JSON
   │ inject teaching protocol      ▼
   │                         <workspace>/.dsh-classroom/studio.json
   │ ctx.webServer prefix    ~/.dsh/classroom/last-workspace.txt
   │ /dsh-classroom
   ▼
Browser client.js → iframe web/index.html + app.js + style.css + engine.js
   │ GET api/state (poll)
   │ POST api/action (notes, quiz answers, sliders, presets, page navigation)
   └────────────────────────────→ same in-memory db → snapshot back to AI tools
```

- **Host：** `index.js` 用 `@deepseek-ai/dsh-tools` 的 `defineTool` 描述工具，再通过 `ctx.tools.register(...)` 注册十个工具；用 `ctx.inject(['systemPrompt'], …)` 注入教学协议，用 `ctx.inject(['webServer'], …)` 注册需认证的同源前缀路由。写入通过 `saveNow()` 原子改名。
- **Client：** `client.js` 由 DSH 的模块加载器加载，注册 `sidebarRightTabs` 与 `sidebar.right.pane.tab`。它是一个 iframe 外壳，真正的界面是无构建步骤的静态 `web/`。
- **状态：** `lib/classroom.js` 提供内置电机课的单页规则；`lib/studio.js` 把每门课统一为带多页 `board`、`quiz`、`notes` 的对象，并保存进度、浏览历史、最近动作。`lib/engine.js` 是确定性电机数值模型；`web/engine.js` 是浏览器副本，必须保持字节相同。

## 目录与职责

| 路径 | 职责 |
|---|---|
| `index.js` | 工具 schema 与描述、教学协议、选课/写页/出题等 AI 动作到 `lib/` 的映射、认证路由、静态资源白名单、工作区绑定与保存 |
| `lib/engine.js` | 电机稳态方程、四象限方向、二阶阶跃数值积分、梯形周期选型与参数夹紧 |
| `lib/classroom.js` | 内置电机课白板、随堂题、便签、证据、事件、重置；也提供被 `studio.js` 复用的电机板书/题默认值 |
| `lib/studio.js` | 初始书库；`hydrateStudio` 校验/修复旧 JSON；课程 CRUD；大纲、多页、概念绑定；`applyStudioAction` 处理界面动作；`viewState`/`studioSnapshot` 输出 |
| `web/app.js` | 拉取状态、轮询、渲染书架/地图/白板/题/实验台、提交 UI 动作；没有外部框架或 CDN |
| `web/style.css` | 米白纸张与深青实验台视觉；响应式右栏布局；打印式板书样式 |
| `web/index.html` | iframe 文档、标题与静态结构 |
| `client.js` | DSH 扩展点适配与入口名称 |
| `locale/{en,zh}.json` | DSH 插件管理页标题/说明/详情文档；构建时无需转译 |
| `docs/*.webp` | 实际 DSH 运行截图；`lru-preview.webp` 用作双语详情页的单张预览 |

## 同源内部 API

所有路由都在配置的 `ROUTE = '/dsh-classroom'` 前缀下，`auth: 'required'`。

| 方法与相对路径 | 请求 | 返回 |
|---|---|---|
| `GET /api/state` | 无缓存 | 当前工作区 `viewState(db)` 快照 |
| `POST /api/action` | JSON UI 动作：添加/擦除便签，作答，调实验参数/预设/模式，切页/历史前进后退，切课，重置等 | 校验并应用后的新状态与 `ok`；无效动作返回 400 和错误信息 |
| `GET /api/health` | 无 | `ok`、包名/版本、schema、绑定的工作区、课程摘要、模式、保存状态。它不替代 DSH 登录；仅用于本机排障与验收 |
| `GET /assets…` | 白名单内 `web/` 文件名 | 静态 JS/CSS/HTML/SVG，`cache-control: no-store` |

路由不是公开 API 合同；版本间可改。不要把它暴露在未认证的反向代理后。浏览器只通过同源相对 URL 请求；状态变化以 Host 返回的权威快照为准，下一次轮询查询新版本。

## 工具与数据流

1. **读资料**由会话里的 AI 完成；`classroom_course.create` 只记录模型填写的 `sources`，并不自行读取 PDF。
2. `lesson_outline.set` 建阶段/概念；`lesson_page.add` 生成独立页面并把它追加到真实浏览历史；`lesson_page.update` 只能改 AI 的旧页，保留题与便签。
3. `classroom_quiz` 把新题挂到当前页并清空该页旧作答。答案校验主要由模型写对 `correctIndex`；这是教学结构，不是防作弊考试系统。
4. 学习者操作产生 `ui.*` 动作，按同一状态机校验，并进入有上限的最近动作日志。AI 调用 `classroom_read` 或兼容的 `motor_lab action="read"` 得到可读中文快照（含学习者原话，便于回应）。
5. `classroom_progress.mark` 接受概念 id 或准确 label，状态只能从四种枚举选择；`mastered` 是模型按证据填写的教学判断，插件不做教育测量学意义上的掌握度推断。
6. 内置电机课仍接受 `motor_whiteboard.show`；在统一书库中它实际调用通用多页作者逻辑，因此旧页可回看，而不是覆盖成单页。`clear` 仅清空当前页。

## 状态与持久化

- 每个工作区独立：`<cwd>/.dsh-classroom/studio.json`。`boundCwd` 来自工具执行时 `run.agent.session.header.cwd`。浏览器动作使用当前绑定工作区；没有绑定目录时不能凭空保存。
- 最近工作区指针：`~/.dsh/classroom/last-workspace.txt`，只用于启动/热重载后的预载。它写入失败不影响按工作区保存。
- `hydrateStudio` 对旧快照做字段校验、范围夹紧与回退，不信任篡改/损坏 JSON；无法解析的文件回退为初始书库。`schema` 字段为将来迁移预留。
- `saveNow()` 先写 `studio.json.<pid>.tmp` 再改名替换，避免普通写入中断留下半个 JSON。它是单进程本地状态；不做跨进程锁、多标签冲突合并或版本库级审计。
- 预置内置课可重置；“删除自编课”只允许 `kind === 'editable'`。切换课程保留各自的当前页；每个工作区只有一个 `activeCourseId`。
- 浏览器自身不把课堂内容写入 localStorage/远程存储；界面动作只通过相对 API 进 Host。测试中的 `node --test` 不接触真实个人工作区。

## 公开发布元数据

- `package.json` 的 `files` 是 npm 包白名单；`test/`、`.github/` 等开发与协作配置只随 GitHub 仓库发布，不进入运行时 tarball。说明仓库工作流与数据边界的文档随包提供，方便从 npm 阅读完整说明。
- `exports` 包含 Host、Client、`locale/*.json`、`icon` 与清单。`dsh.bundle.patch` 指向 `cordis.patch.yml`；`dsh.client` 的 `inject` 声明同源右栏和槽位。模块 id `dsh-classroom` 必须与包名一致。
- `engines.dsh: ^0.4.0-rc.1` 依据实际运行的 DSH 版本填写；升级 DSH 后需重新验证并调整范围，而不是盲目放宽。
- 新增 locale 时请同时修改 `exports`/`files` 与 `test/package.test.mjs` 的预期；详情文档必须存在且只含一行预览图。`docs/DETAIL.md` 为英文、`docs/DETAIL.zh.md` 为中文，均引用实际运行截图。
- `lib/engine.js` 与 `web/engine.js` 如有改动需同步；测试检查字节一致性。

## 测试策略与已知盲点

```bash
npm test
npm run check:pack
```

- `engine.test.mjs`：用解析式与参考数值验证直流电机各模式、边界、效率/选型。
- `classroom.test.mjs`：内置电机课堂的白板、题、答案校验、便签独立、事件上限、重置。
- `studio.test.mjs`：通用书库、课程大纲、多页、修订、历史前进后退与分叉、坏输入、保存恢复。
- `package.test.mjs`：发布元数据本地化、导出与打包白名单、详情图/图标、模块标识匹配、无旧内部标识/个人绝对路径、CI 配置。

这些是快速的确定性单元测试，不是浏览器 E2E 测试装置。`0.2.0` 的人工验收在 Windows + Node 24 + DSH 0.3.0-rc.3 的真实右栏中完成（多页白板/代码/表格、随堂题正误与解析回读、独立文字便签、历史回到那一页、地图跳转到页与概念、实验台调节）。DSH `0.4.0-rc.1` 的兼容验收另确认了 Host/Client 重新加载、右栏入口、原有课程与学习地图渲染、书库回读；新增的交互路径和样式仍应实测。后续改动 UI 时仍应重新手测；不同 DSH 版本的槽位/样式差异也需复验。
