@echo off
setlocal
chcp 65001 >nul
pushd "%~dp0" || exit /b 1
echo Codex Media Guard - Windows
echo 安装只对当前用户生效。请在安装前审阅 guard.cjs 和 install.cjs。
echo 继续会备份用户配置，写入并信任本工具的三个 Codex Hooks。
choice /c YN /n /m "确认安装 [Y/N] "
if errorlevel 2 goto cancel
if not errorlevel 1 goto cancel
node --test guard.test.cjs install.test.cjs
if errorlevel 1 goto failed
node install.cjs install
if errorlevel 1 goto failed
node install.cjs check
if errorlevel 1 goto failed
echo 三条防护规则已通过检查。请在工作结束后重新打开 Codex。
popd
pause
exit /b 0
:failed
echo 未确认安装成功。请检查 Node.js、Codex 及 README.md 的兼容性说明。
popd
pause
exit /b 1
:cancel
popd
exit /b 0
