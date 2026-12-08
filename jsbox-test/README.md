# Booru JSBox 实机测试

在 iPhone 或 iPad 上将 `Booru-Device-Tests.box` 分享给 JSBox 安装，也可以从
Mac 用 AirDrop 发送。用 `pnpm run build:jsbox:test` 重建安装包，构建需要系统
`zip` 命令。安装包已包含当前源码构建出来的 Booru 模块。 [JSBox 安装文档](https://docs.xteko.com/#/package/install)

## 功能测试

打开脚本后点「运行功能」。测试覆盖站点解析、查询参数与假 API Key 编码、普通
JSON/XML 搜索、随机搜索、帖子与标签翻页、计数和错误处理。联网项目只请求用于测试的
API 元数据。报告记录每项结果和耗时，可以用「复制报告」分享。上游站点限流、要求认证或
临时不可用时，对照报错和站点复核。

## Cookie 探针

直接点「运行 Cookie」即可离线检查 Booru 能为 HTTPS 站点配置普通应用 Cookie，并会拒绝
格式错误的值、Cloudflare 挑战 Cookie 和为 HTTP 站点设置的 Cookie。

原生网络测试需要你控制的 HTTPS 探针目标。探针通过 JSBox 原生 `$http` 发送每次新生成的
虚拟标记，报告记录每一跳是否收到标记。使用专用于测试的主机名，避免设备已有的站点会话。

在你控制的主机上启动附带的探针服务，把下面两个示例地址换成你自己的地址。

```sh
node jsbox-test/cookie-probe.mjs \
  --origin-a https://probe-a.example.com \
  --origin-b https://probe-b.example.com
```

服务默认监听 `127.0.0.1:8787`。让两个 HTTPS 源的反向代理把
`/booru-cookie-probe/v1/` 路径转发到同一个服务。代理应保留外部 `Host`，覆盖
`X-Forwarded-Proto` 为外部的请求协议，并原样转发 `Cookie`、响应状态与 `Location`，
关闭该路径的缓存。TLS 证书必须受 iPhone 或 iPad 信任。用两个不同主机名测试
跨主机行为，也可换成同一主机的不同 HTTPS 端口重跑跨端口检查。访问每个源的
`/booru-cookie-probe/v1/health` 可确认代理回报的源是否与配置相符。

要加测 HTTPS → HTTP，启动时再传 `--downgrade-origin http://probe-a.example.com`，
并转发该 HTTP 探针路径。这个 HTTP 落点应直接提供探针响应。HTTPS 强制升级、
ATS 或设备网络策略可能阻止抵达落点。 [Apple ATS 文档](https://developer.apple.com/documentation/bundleresources/information-property-list/nsapptransportsecurity)

在应用中点「配置 Cookie 探针」，填写两条 HTTPS 源和可选 HTTP 落点，保存后点
「运行 Cookie」。以下通过条件用于判断原生 `$http` 的 Cookie 隔离行为。

| 用例 | 通过条件 |
| --- | --- |
| HTTPS A、B 直连 | 两个源分别收到本次标记 |
| 直连后再请求，省略自定义 Cookie | 两个源均未收到任何探针标记 |
| 同源重定向，分别覆盖 301、302、303、307、308 | 起跳与最终落点均收到本次标记 |
| 跨源重定向，分别覆盖 301、302、303、307、308 | 起跳收到标记，跨源落点收到请求且无探针标记 |
| 跨源后返回 A | B 与返回后的 A 均收到请求且无探针标记 |
| HTTPS 降级到 HTTP（可选） | HTTP 落点收到请求且无探针标记 |

没有观察到落点请求时显示「未判定」。若跨源或 HTTP 落点收到探针标记，该项显示「失败」。
探针服务只接受启动时配置的源和固定测试路径，短期保留布尔观测，不写入 Cookie 值。

## 2026-12-08 真机结果

用户在 iOS 27.2.1、JSBox 2.32.0 上实测，A 和 B 使用同一主机的不同 HTTPS 端口。
11 项功能检查全部通过。真实请求覆盖 Derpibooru 和 Safebooru，查询凭据的编码使用虚拟值离线检查。

| Cookie 用例 | 结果 |
| --- | --- |
| 旧版库的自定义 Cookie 限制（历史对照） | 当时的四个公开入口均返回预期的拒绝错误 |
| A、B 直连及无 Cookie 对照 | 指定 Cookie 时两端均收到标记，省略时均无标记 |
| 同源 301、302、303、307、308 | 五种状态均在落点保留标记 |
| 跨源 301、302、303、307、308 | 五种状态均把标记转发到另一 HTTPS 端口 |
| 跨源往返 A → B → A（302） | B 和返回后的 A 均收到标记 |
| 跨主机名、HTTPS → HTTP 降级 | 本轮未测 |

同一主机的不同端口属于不同源。实测表明，JSBox 原生 `$http` 的自动重定向在这种情况下
继续发送手动设置的 Cookie。当前 Booru 的 JSBox 入口接受应用 `cookie`。Booru 要求起始
请求使用 HTTPS 并匹配配置的站点源，后续跳转由 `$http` 处理。
