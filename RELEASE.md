# 发布手册（维护者）

本文件写给仓库所有者。包已整理成可以推送到 GitHub、再发布到 npm 的状态；下面命令不会替你登录、创建远程仓库或发布。

> 当前维护版本为 `0.2.1`（面向 DSH `0.4.0-rc.1` 的兼容修复）；下文已按该版本更新。`0.2.0` 是面向 DSH `0.3.0-rc.3` 的历史版本。

## 0. 发布前已替你检查的事

- 公共包名 `dsh-classroom` 在 2026-12-26 查询 npm registry 返回 404；GitHub 的全局仓库名是否已被占用只有你在登录后创建时才知道。若 npm 名称后来被占用，请选一个未被占用的公开包名，并同步改 `package.json.name`、`cordis.patch.yml` 里的 `name`、`client.js` 的模块 id 与 `test/package.test.mjs`。
- 本包是可直接发布的 ESM bundle，无第三方依赖、无 install/postinstall 脚本，没有需要 DSH 审批的构建脚本。
- `package.json.engines.dsh` 为 `^0.4.0-rc.1`，来自实际运行版本；更宽兼容性未验证。
- 目录里的 `.git` 若存在，为本地初始仓库；推送时用自己的 GitHub 账号。

## 1. 本地终检

在仓库根目录（`package.json` 所在处）：

```powershell
npm test
npm run check:pack
npm pack --dry-run --json
```

确认测试全部通过；输出中的包名应是 `dsh-classroom@0.2.1`，tarball 应包含运行时 `index.js`、`client.js`、`lib/`、`web/`、`locale/`、`docs/`、`icon.svg`、`cordis.patch.yml`、README/LICENSE 等；**不应**包含 `node_modules`、`.dsh-classroom`、测试工作区快照、`.git` 或环境临时文件。实际打包可执行：

```powershell
npm pack
```

会生成 `dsh-classroom-0.2.1.tgz`；它已被 `.gitignore` 忽略，发布前可删除，不要把 `.tgz` 提交进仓库。

## 2. 推送到 GitHub

先在 GitHub 网页创建一个公开仓库，建议名 `dsh-classroom`。不要勾选自动生成 README/LICENSE/gitignore，否则会与本仓库内容冲突。若本目录还没有 `.git` 或你想用自己的提交身份：

```powershell
git init -b main
git config user.name "你的名字"
git config user.email "你的 GitHub 绑定邮箱或 noreply 邮箱"
git add .
git commit -m "chore: release v0.2.1"
```

> 提交作者、提交者邮箱会公开出现在 GitHub。不要把 secrets、QQ 邮箱或私人邮箱强行写进包文件；如需保护隐私，用 GitHub 提供的 noreply 地址作为提交邮箱即可。包内 `author` 是中性署名 `dsh-classroom contributors`，你可改成自己的名字/主页。

创建远程空仓库后（把 `<你的GitHub用户名>` 换成真实值）：

```powershell
git remote add origin https://github.com/<你的GitHub用户名>/dsh-classroom.git
git push -u origin main
```

建议顺手把仓库 About 填成一句英文或中文简介，并加 topics：

```text
dsh-plugin, deepseek-harness, dsh, education, interactive-whiteboard, tutoring
```

创建后，可在 `package.json` 增加真实的元数据（目前故意没有写占位 URL）：

```json
"homepage": "https://github.com/<你的GitHub用户名>/dsh-classroom#readme",
"repository": {
  "type": "git",
  "url": "https://github.com/<你的GitHub用户名>/dsh-classroom.git"
},
"bugs": {
  "url": "https://github.com/<你的GitHub用户名>/dsh-classroom/issues"
}
```

改完后重跑 `npm test`、提交并推送。不要在 URL 中写 token。仓库是公开的之后，在 **Settings → Security** 开启 **Private vulnerability reporting**，让 [SECURITY.md](SECURITY.md) 的私密报告入口可用。

## 3. 发布 GitHub Release

```powershell
git tag -a v0.2.1 -m "dsh-classroom v0.2.1"
git push origin v0.2.1
```

在 GitHub 仓库 **Releases → Draft a new release** 选择 tag `v0.2.1`，标题 `dsh-classroom v0.2.1`，把 `CHANGELOG.md` 中该版本内容粘贴进去。GitHub 会自动提供 Source code (zip/tar.gz)。你可以在 Assets 附上 `npm pack` 生成的 `.tgz`（可选），或仅让 npm 提供正式发行包。

## 4. 发布到 npm

需要自己的 npm 账号并登录（如启用 2FA，准备验证器）：

```powershell
npm login
npm whoami
npm publish --access public
```

- `npm publish` 会在终端提示/打开浏览器登录或要求一次性验证码；验证码和 token 不要发给别人或 AI。
- 首次公开发布建议在确认真实 GitHub URL 后再执行；不要公开测试 token，也不要从不明代理发布。
- 若以后使用 GitHub Actions 的 OIDC Trusted Publishing，先在 npm 网站为包配置 Trusted Publisher；本仓库默认没有启用自动发布，以免未配置时产生误导性的失败。发布后核对：

```powershell
npm view dsh-classroom@0.2.1 name version license repository.url dist.tarball dist.integrity
```

查看 npm 页面是否显示 MIT、中英摘要、README、文件夹/关键包。npm 包一旦公开发布，即使能从 registry unpublish，也可能被镜像/缓存，且受 npm 政策限制；发现问题优先发新补丁版而不是依赖撤回。

## 5. 让别人能搜到并安装

1. 确认 GitHub 仓库有 topic `dsh-plugin`。社区材料把它列为自动发现信号。
2. 到 [dsh-market/dsh-market](https://github.com/dsh-market/dsh-market) 的 GitHub 仓库按 README 的 **Submit your plugin** 说明投稿/登记；它面向 DSH 用户，可从 GitHub 自动同步插件。
3. 可选：[awesome-dsh-plugin](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin) 等社区精选目录按各自贡献说明提交条目。
4. 发一条简洁的发布说明，附 `docs/lru-preview.webp` 实际截图、已测试 DSH 版本、安装方法与限制；不要把它宣传为官方 DSH 或通用自动教师。

## 6. 发布后人工验证

- 在另一个干净 DSH profile（或另一台电脑/虚拟机）安装刚发布的包，核对插件管理页标题/描述/图标/详情图片；在中文和英文语言环境无缺图或 metadata 诊断。
- 新工作区打开右栏共学讲堂：默认内置直流电机课能显示；新建课程、写两页、出题、便签、后退/前进、地图跳回页都可用。
- 检查生成的 `studio.json` 只在测试工作区；撤回任何测试状态。不要把开发机路径或私人书库提交回仓库。
- 在 Issues/Security 中留意兼容性和安装反馈；只在复制出真实可复现结果后调整兼容声明。

## 版本号规则

- 修复向后兼容问题：`0.2.2`，同时更新 `package.json`、`index.js` 的 `VERSION` 与 `CHANGELOG.md`。`test/package.test.mjs` 会检查 host 版本与清单一致。
- 新增向后兼容能力：`0.3.0`（若仍在 0.x）。`0.2.1` 是为适配 DSH `0.4.0-rc.1` 的运行时兼容修复，不代表同时兼容旧版 DSH。
- 改名、工作区目录或工具协议破坏性变更：提升 minor（0.x 阶段）或 major，并在更新日志写迁移提示。
- 升级 `engines.dsh` 前先在对应 DSH 版本上真机复验并保留记录。
