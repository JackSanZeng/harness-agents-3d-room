@echo off
rem 启动“AI 之家”的控制服务，并在浏览器里打开网页。
rem 第一次运行会先构建网页（需要已经执行过 npm install）。
set "PATH=D:\program files\nodejs;%PATH%"
cd /d "%~dp0"
if not exist web\node_modules (
  echo 第一次使用，正在安装网页依赖...
  pushd web
  call npm install
  popd
)
if not exist web\dist\index.html (
  echo 正在构建网页...
  pushd web
  call npm run build
  popd
)
echo.
echo 关闭这个窗口，控制服务就停止了。
echo.
node server\server.mjs --open
echo.
echo 控制服务已经退出（如果上面有红字，那就是出错的原因）。
pause
