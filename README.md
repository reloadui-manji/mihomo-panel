# mihomo panel

在线使用：https://reloadui-manji.github.io/mihomo-panel/

一个轻量的 [mihomo](https://github.com/MetaCubeX/mihomo)（Clash.Meta 内核）网页控制面板，基于 Vue 3 + Vite + TypeScript。
构建产物是纯静态文件，可以直接放进 mihomo 的 `external-ui` 目录，也可以部署到任意静态托管。

## 功能

- **概览**：实时上传/下载速度和最近 60 秒流量曲线、总流量、活动连接数、内存占用、连接地图
- **代理**：一键切换规则 / 全局 / 直连模式；按窗口宽度分一到三列列出代理组（按配置顺序），手动选择节点，整组测速（每次 8 个节点并发，结果陆续出来，订阅节点走代理集合的测速接口，失败的显示“超时”或“失败”，鼠标停上去看原因）或单节点测速，自动组里也能单独测速，按延迟排序；代理集合（proxy-providers）的订阅用量、更新和健康检查
- **连接**：在地图上查看目标 IP 所在的国家和地区，按来源设备筛选，按主机、IP、地区、规则、链路或进程搜索。列表显示每条连接的速度和流量，支持排序、暂停、断开单个、某台设备或全部连接
- **规则**：规则列表搜索（大量规则分页渲染），规则集合（rule-providers）更新
- **日志**：实时日志，可切换级别、过滤、暂停、清空
- **配置**：修改运行中的模式、日志级别、混合端口、allow-lan、IPv6、TUN；重载配置文件、更新 GEO 数据库、清空 FakeIP / DNS 缓存、重启内核；在线更新核心（自动、正式版或 alpha 渠道，完成后自动重启并显示新版本）；测速地址和超时等面板设置
- 支持保存多个后端，在左边栏一键切换；内置跟随系统及多套浅色 / 深色主题（霜青、素笺、樱雾、极光、琥珀、深林），侧边栏与「配置 → 面板设置」均可实时切换
- 自适应屏幕：窄屏时侧边栏变成顶部标签栏，手机上表格变成卡片
- 性能：浏览器标签页切到后台时自动断开实时数据流，日志批量刷新，连接和日志列表分批渲染

### 连接地图

「概览」和「连接」按目标国家或地区汇总活动连接。点选地区可高亮连线，点击地图标题可收起。在「连接」页，地图跟随设备筛选、搜索和暂停，统计所有匹配的连接，包括列表里尚未展开的部分。

连线从来源设备图标指向地区代表点，仅表示访问关系。面板优先使用 mihomo 返回的地区，缺失时按需加载随面板打包的 IPv4 / IPv6 离线库（约 1.1 MiB），不会向第三方发送访问记录。内网地址、仅有域名且缺少地区信息等情况计入「未定位」。IP 归属地可能与服务器实际位置不同。

底图和地区标记取自 [Natural Earth](https://www.naturalearthdata.com/)。离线库来自 [ip-location-db 的 server-country 数据](https://github.com/sapics/ip-location-db)（PDDL），维护者可运行 `node scripts/update-geoip.mjs` 更新。它与内核的 GEO 数据库分别更新。

## mihomo 配置

在 mihomo 配置里开启外部控制器：

```yaml
external-controller: 127.0.0.1:9090
secret: "你的密钥"        # 建议设置
external-ui: ui            # 可选：让 mihomo 直接托管面板
```

## 开发

需要 Node.js 22.12 或更新版本。

```bash
npm install
npm run dev        # 本地开发，打开终端里显示的地址，填入控制器地址和密钥
npm test           # 单元测试和页面测试
npm run build      # 类型检查并构建到 dist/
```

## 部署

**让 mihomo 托管（推荐）**：面板由 mihomo 自己提供，网址和其他网页分开，保存的密钥别的网页读不到，也没有混合内容的问题。
在 mihomo 配置里加上：

```yaml
external-ui: ui
external-ui-url: https://reloadui-manji.github.io/mihomo-panel/mihomo-panel.zip   # 始终是 main 分支的最新版
```

重启 mihomo 后访问 `http://控制器地址:端口/ui/`。以后在面板的「配置 > 更新 mihomo 托管的面板」点一下即可更新。
也可以手动把 `dist/` 里的全部文件复制到 `external-ui` 指向的文件夹。

**后端导出 / 导入**：在「添加 / 管理」页可以把已保存的后端导出成文件，换浏览器或换网址时再导入。文件里有密钥明文，请妥善保管。

**单独托管**：把 `dist/` 放到任意静态服务器即可。所有路径都是相对路径，路由使用 hash 模式，不需要服务端重写。
注意：从 HTTPS 页面连接 HTTP 的控制器会被浏览器当作混合内容拦截，这种情况请在本地打开面板，或给控制器配上 HTTPS；如果 HTTPS 控制器使用自签名证书或内网 IP（例如 `https://172.21.0.1:9443`），请按面板提示先在新标签页打开控制器地址并信任证书，再返回重试。

**链接预填后端**：访问时带上 `?hostname=127.0.0.1&port=9090&secret=xxx`，面板会自动保存并使用这个后端
（与 yacd、metacubexd 的约定一致）。读取后会从地址栏清除预填参数。初次访问的请求仍可能被服务器记录，建议在「添加 / 管理」页输入密钥。

## 安卓应用

浏览器不让网页连接证书不受信任的后端，也不让 HTTPS 页面连接 HTTP 后端。安卓应用（`android/`，用 Capacitor 打包）
把这些请求交给原生代码发出，所以没有这两个限制：

- 可以直接连接 `http://` 控制器。
- 证书不受系统信任时（例如自签名证书），会弹出它的 SHA-256 指纹请你核对，确认后只信任这一张证书；
  证书变了会再次提醒。可以在 mihomo 所在机器上用下面的命令查看证书指纹：

  ```sh
  openssl x509 -in 证书.pem -noout -fingerprint -sha256
  ```

**首次安装**：在手机浏览器中[下载 APK](https://reloadui-manji.github.io/mihomo-panel/mihomo-panel.apk)。如果还在用 v0.1.0.20 或更早的临时签名版本，请先在「添加 / 管理」里导出后端，卸载旧版，安装新版后导入。导出文件包含密钥，请妥善保管。

**自动更新**：安卓应用启动时自动检查新版本，运行期间距上次成功检查满 6 小时后，回到前台会再次检查。可在「配置 → 面板设置」关闭自动检查或点「检查应用更新」。确认更新后，首次安装可能需要在系统设置里允许本应用安装未知应用。返回面板后会下载 APK，校验 SHA-256、包名、版本和签名，再由系统提示确认安装。更新保留已保存的后端和设置。

**发布签名**：Pages 工作流使用固定签名发布 APK 和 `app-update.json`。请备份密钥和密码，后续版本需沿用同一签名。签名缺失或构建失败时，本次部署中止，线上保留上一版。维护者需在仓库「Settings > Secrets and variables > Actions」里添加下列密钥。

| Secret | 内容 |
| --- | --- |
| `ANDROID_KEYSTORE_BASE64` | 签名文件的 base64，例如 `base64 -w0 release.jks` 的输出 |
| `ANDROID_KEYSTORE_PASSWORD` | 签名文件密码 |
| `ANDROID_KEY_ALIAS` | 密钥别名（可选，默认 `mihomo-panel`） |

签名文件可以这样生成（请妥善保管，不要提交到仓库）：

```sh
keytool -genkeypair -v -keystore release.jks -alias mihomo-panel -keyalg RSA -keysize 4096 -validity 36500
```

本地构建需要 Node 24、JDK 21 和 Android SDK。在仓库根目录运行以下命令即可测试并生成调试版 APK。

```bash
npm run build && npx cap sync android
cd android && ./gradlew :app:testDebugUnitTest assembleDebug
```

## 自动发布

仓库里有三个 GitHub Actions 流程：

- **CI**（`.github/workflows/ci.yml`）：推送到 main 或提交 PR 时运行前端测试、构建和 Android 单元测试。
- **GitHub Pages**（`.github/workflows/pages.yml`）：推送到 main 时构建并发布到 Pages，同时发布 `mihomo-panel.zip` 给 `external-ui-url` 使用，以及安卓应用和更新清单。应用使用工作流运行编号作为 `versionCode`，从本站读取更新清单，无需配置 mihomo 后端。
  第一次使用前，到仓库 Settings > Pages，把 Source 设为 “GitHub Actions”。
  免费账号的 Pages 需要公开仓库，仓库是私有时这个流程会自动跳过。
- **Release**（`.github/workflows/release.yml`）：推送 `v` 开头的标签或在网页上发布 Release 时，把构建好的 `dist/` 打包成
  `mihomo-panel.zip` 挂到 Release 上：

  ```bash
  git tag v0.1.0
  git push origin v0.1.0
  ```

  也可以在 GitHub 网页的 Releases 里点 “Draft a new release”，新建标签 `v0.1.0` 后发布，流程会自动把压缩包补上去。

  也可以让 `external-ui-url` 指向最新正式版的压缩包（只在发布新版本时更新）：

  ```yaml
  external-ui: ui
  external-ui-url: https://github.com/<用户名>/mihomo-panel/releases/latest/download/mihomo-panel.zip
  ```

## 项目结构

```
src/
  api/          backend.ts 后端管理 · client.ts 请求与 WebSocket 地址 · mihomo.ts 接口和类型
  composables/  useStream 流式接口（自动重连）· settings 面板设置 · toast 提示
  assets/       世界地图、地区标记位置、离线 IP 库
  components/   流量曲线、连接地图、代理组卡片
  views/        各个页面
tests/          vitest + happy-dom 测试，用模拟的 fetch 和 WebSocket 代替真实内核
```

接口参考：[mihomo API 文档](https://wiki.metacubex.one/api/)。
