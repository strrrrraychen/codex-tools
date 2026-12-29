@echo off
setlocal
chcp 65001 >nul
pushd "%~dp0" || exit /b 1
echo Codex Media Guard - 撤下本工具的三条钩子，保留其他配置和备份。
node install.cjs rollback
if errorlevel 1 goto failed
echo 防护已撤下。工作结束后请重新打开 Codex。
popd
pause
exit /b 0
:failed
echo 未能自动撤下，请核对当前配置和 README.md。
popd
pause
exit /b 1
