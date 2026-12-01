# Dela 中大版 · 手机端

Flutter 客户端 + Node 网关，把 Dela 的 Agent 协议暴露成 HTTP + SSE，手机可以连电脑上的 Dela，也可以在手机本机运行。

## 目录

| 路径 | 说明 |
| --- | --- |
| `app/` | Flutter 客户端 |
| `gateway/` | Node 网关（TypeScript） |
| `vendor/dela-sysu/` | 复用自 Dela 中大版的 core 源码（GPL-3.0） |

`vendor/dela-sysu/src` 是上游源码的镜像，只读使用；修改请回到上游。

## 构建网关

```powershell
cd gateway
npm install
node node_modules\tsx\dist\cli.mjs build.ts
node dist\main.cjs --lan
```

默认端口 `47821`，配对码可通过 `DELA_MOBILE_CODE` 指定。

## 构建 Android

```powershell
cd app
flutter pub get
flutter build apk --release
```

产物在 `app/build/app/outputs/flutter-apk/app-release.apk`。

## 许可

GPL-3.0-or-later，见 `LICENSE`。本项目为 Dela 的独立适配，与中山大学无隶属关系。

## 官网

https://delasysu.netlify.app

