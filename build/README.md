# Build Directory

Wails v3 构建资源目录。

- `appicon.png`：应用图标源（1024x1024）
- `config.yml`：应用元数据（productName / version / companyName…）与 `wails3 dev` 配置
- `Taskfile.yml`：通用构建任务（前端构建、bindings 生成、依赖安装）
- `windows/`：Windows 产物
  - `icon.ico`：exe 图标（`wails3 generate syso -icon`）
  - `info.json`：版本资源（ProductVersion / CompanyName 等，tag 对应版本）
  - `wails.exe.manifest`：DPI / 权限清单（asInvoker、per-monitor-v2）
  - `Taskfile.yml`：Windows 构建任务（`wails3 task windows:build`、`generate:syso`）
- `bin/`：输出目录（`annoti.exe`，git 忽略）
- `dist/`：发布产物（git 忽略）

## 常用命令

```bash
wails3 task dev            # 开发模式（Go 热重建 + Vite HMR）
wails3 task build          # 生产构建 → build/bin/annoti.exe
wails3 generate bindings -ts -i   # Go 服务方法变更后重新生成前端绑定
wails3 generate syso -arch amd64 -icon build/windows/icon.ico \
  -manifest build/windows/wails.exe.manifest -info build/windows/info.json \
  -out rsrc_windows_amd64.syso    # 更新版本资源
```
