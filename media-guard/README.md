# Codex Media Guard

**给 Windows 版 Codex 的本地多媒体防护工具。** 连续试听录音、审片或分析大量截图时，如果相同的媒体反复留在对话里，Codex 可能在刚压缩完上下文后又提交大批旧内容。这个工具会在识别到高风险情况时暂停请求，提醒你保存进度，换一个干净的对话继续。

Local Windows hooks for Codex. Detect retained audio and repeated image compaction, then pause risky submissions. No external service, API key, or npm package is required by the guard.

## Hooks 是什么

Hooks（钩子）是 Codex 在特定时机调用的程序。装好后由客户端自动触发，不用每次在聊天里点选 Skill。本项目是独立的社区工具，依赖 [Codex 官方 Hooks 接口](https://developers.openai.com/codex/hooks/)。

| 触发时机 | 做什么 |
| --- | --- |
| `UserPromptSubmit` 提交消息前 | 音频积累较多时提醒助手留存进度。已有明显风险时，阻止再次提交。 |
| `PreCompact` 自动压缩前 | 检查当前会话保留的音频量及近期图片压缩记录，命中条件时请求停止本轮。 |
| `PostCompact` 自动压缩后 | 检查保存下来的媒体。仍处于高风险状态时，请求停止后续处理。 |

工具保留手动压缩入口。它不会删除或改写原对话，不会替你生成摘要、搬运附件、开新对话或更改模型。它只能对客户端交给钩子的事件作出响应，无法追回已经发生的请求。

## Windows 快速安装

1. 使用平时运行 Codex 的 Windows 账号。先打开过一次 Codex，确认存在 `%USERPROFILE%\.codex\config.toml`，并安装 [Node.js](https://nodejs.org/) 22 或更高版本。需要支持 `app-server` 和 `hooks/list` 的 Codex。
2. 从 GitHub **Code → Download ZIP** 下载并完整解压。先阅读 [防护程序](guard.cjs) 和 [安装程序](install.cjs)。
3. 双击 **install.cmd**，确认后按 **Y**。它先运行本地测试，再安装并验证三条钩子。无需管理员权限。
4. 当前工作结束后重开 Codex。要验证安装，可在解压目录运行 `node install.cjs check`。结果中应有三条记录，每条都显示 `trusted` 和 `true`，且 `errors` 为 0。

也可以在解压目录用 PowerShell 分步操作。

```powershell
node --test guard.test.cjs install.test.cjs
node install.cjs install
node install.cjs check
```

**安装会改变当前用户的 Codex 配置。** 安装程序检查脚本的 SHA-256，将独立副本放到用户的 `.codex` 目录，在 `hooks.json` 追加三条命令，通过本机 Codex 查询命令的哈希，并在 `config.toml` 为这三条命令记录信任。现有配置改写前会在原目录生成带 `.before-media-` 的本机备份。不要分享这些备份，里面可能有个人配置。若有不同版本的同名钩子、用户目录重定向或不兼容的路径，安装可能停止，请先核对既有配置。

## 收到暂停提醒后怎么办

例如，你正在复核一段采访，已经听到 08:40，接下来还要听 12 分钟。按以下方式接续，可以保留对工作有用的信息。

1. 在项目文件中记下版本、已核实的时间段、疑点和下一个动作。尽量每批保存一次，暂停后也能找回。
2. 在同一个项目里新建空白对话。从旧对话分叉可能继承旧音频。
3. 让新对话先读文字进度，只加载待核实的片段。必要时回听原音。未审完的版本继续标为待审。

> 示例交接：请读取 review.md。采访 v3 的 00:00–08:40 已听完，07:12 的人名待核。先从 08:40 接着听，最后单独核对人名。

## 判断条件与局限

- [音频输入文档](https://developers.openai.com/api/docs/guides/audio-understanding)给出的单次解码音频总量上限为 64 MiB。按 24 kHz、单声道、16 位估算，约为 23 分 18 秒。录音格式和解码器会影响估算。累计达到 15 分钟时，可在下次提交时给助手一条保存进度的提醒。
- 已知时长达到估算上限，或本地裁剪后仍保留至少 22 分钟音频时，会请求暂停。无法识别时长时，另查是否有重合录音连续留在两份本地检查点中，且最近实测输入至少 10 万 Token。
- 图片检查要求 5 分钟内两份检查点保留相同的至少 8 张图片，顺序相同，中间只有 1 到 3 次实测请求，同时满足高输入及前后降幅很小等条件。普通图片重复使用本身不会触发。
- 每次读取当前交互会话的首条元数据及至多 160 MiB 的日志尾部。运行时不写入对话文件，不上传媒体或会话，不启动模型。提交提示会给模型增加少量文字。无法识别的文件结构、文件未写完、钩子超时、非标准音频格式或客户端升级都可能导致漏检。合法的大型任务也可能被暂停。
- 适用范围为 Windows、默认 Codex 用户目录及本机交互会话。若 Node.js 安装路径带空格，需支持 Windows 短路径。诊断结果不代表实际账单，不承诺固定节省比例。

## 回退与升级

双击 **uninstall.cmd**，或从本版本目录运行下面的命令。

```powershell
node install.cjs rollback
```

这会撤下本工具注册的钩子和对应信任条目，保留脚本副本、配置备份和会话。若其他工具后来调整了相同事件的顺序，程序会停止自动回退，以免影响别的钩子。不要直接用旧文件覆盖整个配置。Codex 升级后请重新运行检查，必要时用隔离测试复核客户端是否仍然响应拦截。

## 如何验证

[离线复现实验](lab/README.md)用合成静音和本机回环模拟服务比较实际发出的请求。一次 Windows 测试中，工具在同一轮依次返回 12、11、1 段一分钟 MP3。对照组的第四次请求包含 23 段音频，开启防护后客户端在第四次请求前停止。短录音与后续文字均通过。不同版本的表现可能变化。

相关公开讨论见 [Windows 音频压缩报告](https://github.com/openai/codex/issues/70536)、[历史音频重复提交报告](https://github.com/openai/codex/issues/71480) 和 [上游调整压缩提示的改动](https://github.com/openai/codex/pull/70348)。判断是否解决问题时，应核对实际请求和保留的媒体。
