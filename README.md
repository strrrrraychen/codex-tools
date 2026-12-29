# Codex 工具箱

这里收集日常使用 Codex 时用到的小工具。每个工具放在独立目录，按需安装。

## [多媒体防护 · Media Guard](media-guard/)

连续听录音、看视频或分析大量截图时，如果 Codex 反复压缩、又把旧素材带进请求，这个工具会暂停高风险操作，提醒你保存进度，减少重复提交。

**Hooks（钩子）** 是 Codex 在指定时机自动运行的小程序。这个工具会在提交消息前、自动压缩前后检查当前对话。检查在本机完成，无需每次手动调用。

[下载 ZIP](https://github.com/strrrrraychen/codex-tools/archive/refs/heads/main.zip) · [安装、使用和卸载](media-guard/README.md) · [查看源代码](media-guard/guard.cjs)

Windows 用户先准备好 Codex 和 Node.js 22+。解压后打开 `media-guard` 文件夹，阅读说明，双击 **install.cmd**。安装会备份当前用户配置，并注册和信任三条钩子。需要停用时双击 **uninstall.cmd**。
