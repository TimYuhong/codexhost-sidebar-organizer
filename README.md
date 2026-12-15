# 侧栏整理 · Sidebar Organizer

适用于 **CH Web 和 CH Desktop（CodexHost 桌面壳）**，自动隐藏「最近」中重复的项目会话与群聊入口。

![侧栏整理效果预览](preview.png)

*真实侧栏效果；项目和会话名称已替换为脱敏示例。*

## 功能

- 已归属项目的会话及其显示的子会话不再重复出现在「最近」，项目展开或折叠均生效。
- 群聊区存在时，群聊入口不再重复出现在「最近」，群聊区折叠后仍生效。主动隐藏群聊区时，保留没有其他侧栏入口的最近群聊；相同群聊已有独立或置顶入口时继续去重。
- 新建会话、项目、原生分区、搜索和导航均沿用宿主行为。自定义分区成员不参与项目去重。
- 兼容「侧栏委派树」的交接会话显示，去除误继承的群聊标签，同时保留正常的非项目对话。
- 停用插件即可恢复原有「最近」列表。
- 侧栏较晚加载或重新创建时，插件会自动恢复去重，无需重新开关。

## 安装

从 [Releases](https://github.com/TimYuhong/codexhost-sidebar-organizer/releases/latest) 下载唯一的 `.zip` 安装包，在 CodexHost 的「插件 → 导入插件 → 本地 .zip」导入并启用「侧栏整理」。社区市场收录后，也可在社区插件中搜索安装。

CH Desktop 指 CodexHost 桌面壳，与 CH Web 共用插件的 Web 入口。宿主可能显示「仅 CH Web」标签；该标签按入口类型生成。此插件不提供官方 Codex Desktop 注入入口。

## 数据与资源

仅在本机读取工作区归属，并根据当前侧栏已有的群聊入口去重。不读取消息正文，不保存或修改会话数据。使用一个同源复用连接订阅工作区变化，无额外群聊请求、后台进程、空闲轮询或持续扫描。

插件通过 CodexHost 的扩展机制安装，不修改宿主文件。宿主升级不会覆盖插件源文件；若上游侧栏结构或接口变化，可能需要更新插件。

## 开发

零运行时依赖。`manifest.json` 声明 Web 入口，`web.mjs` 负责侧栏过滤，`state.mjs` 处理项目和群聊归属，`web.css` 应用隐藏标记。

运行现有状态逻辑检查：

```sh
npm test
```

发布包根目录包含 `manifest.json`、`web.mjs`、`state.mjs`、`web.css`、`preview.png`、`README.md` 和 `LICENSE`。Release 另附与包内逐字节相同的 `preview.png`。

## English

Sidebar Organizer supports **CH Web and CH Desktop (the CodexHost desktop shell)**. It hides project conversations and their displayed descendants from Recents, regardless of project expansion. Group entries do not repeat while the Group chats section is present, including when collapsed. If the section is hidden, recent groups remain unless the same group has another standalone or pinned sidebar entry.

Native conversation creation and sidebar interactions stay intact. The plugin reads workspace membership metadata and deduplicates group entries from the sidebar itself. It never reads message bodies or modifies conversation data or Host files. One workspace subscription; no extra group requests, background process or idle polling. The preview uses anonymized sample names.

Download the ZIP from [Releases](https://github.com/TimYuhong/codexhost-sidebar-organizer/releases/latest) and import it in CodexHost's Plugins page. The Host's “CH Web only” badge describes the entry type; the same Web entry also runs inside the CH Desktop shell. This plugin does not inject into the official Codex Desktop app.

## License

[MIT](LICENSE)
