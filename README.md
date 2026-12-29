# Codex 工具箱

这里收集日常使用 Codex 时用到的小工具。每个工具放在独立目录，按需安装。

## [多媒体防护 · Media Guard](media-guard/)

连续听录音、看视频或分析大量截图时，如果 Codex 反复压缩、又把旧素材带进请求，这个工具会暂停高风险操作，提醒你保存进度，减少重复提交。

**Hooks（钩子）** 是 Codex 在指定时机自动运行的小程序。这个工具会在提交消息前、自动压缩前后检查当前对话。检查在本机完成，无需每次手动调用。

[下载 ZIP](https://github.com/strrrrraychen/codex-tools/archive/refs/heads/main.zip) · [安装、使用和卸载](media-guard/README.md) · [查看源代码](media-guard/guard.cjs)

Windows 用户先准备好 Codex 和 Node.js 22+。解压后打开 `media-guard` 文件夹，阅读说明，双击 **install.cmd**。安装会备份当前用户配置，并注册和信任三条钩子。需要停用时双击 **uninstall.cmd**。

## [人味儿 · renwei](renwei/)

把语音转写、微信和视频口播改成平时会说的话。它会检查前后有没有说通，保留没说死的事，也允许一句都不改。

> 「因本人尚未下班，晚餐请大家先吃，无须等候。」 → 「我还没下班，你们先吃，不用等我。」

这是一个 Codex 技能，单独安装即可。把下面这句话发给 Codex。

```text
请用 $skill-installer 从 https://github.com/strrrrraychen/codex-tools/tree/main/renwei 安装 renwei。如果已有同名技能，先别覆盖。
```

装好后，输入 `$renwei` 再粘贴原稿。例如「`$renwei` 帮我理成一条发给朋友的微信，只改拗口的地方。」

[安装与使用指南](renwei/README.md) · [8 个改稿示例](renwei/docs/examples.md) · [6 组对照题](renwei/docs/check.md) · [查看技能原文](renwei/SKILL.md)
