# Booru 源功能实测

测试日期：2026-12-04（北京时间）。版本：`booru@2.9.0`，代码基线 `1857987`。

通过项目的公开入口发起匿名请求，覆盖 `src/sites.json` 全部 15 个源，包括原测试套件跳过的 6 个。搜索用 `cat` 和站点适用的安全评级条件，常规每页取 2 条。普通搜索从 `page: 0` 开始，对首页重复或拒绝第 0 页的站点追加第 1、2 页。分页以返回 ID 是否改变为准。标签检查名称和分页，计数检查非负数结果，网页和媒体链接使用 HEAD 检查。认证后的调用、媒体正文和浏览器页面内容未验证。

## 逐源结果

**通过**表示该项在本次抽样中可用。**部分**表示需要特定参数、结果不完整或存在已复现的行为问题。**未验证**表示搜索未提供可供检查的 URL。所有源的站点键、配置域名、别名解析及 `postView(id)` 本地拼接均通过。

| 源 | 普通搜索 / 搜索翻页 | 随机搜索 | 标签 / 标签翻页 | 帖子计数 | 详情页 HEAD | 原图 / 样图 / 缩略图 HEAD |
| --- | --- | --- | --- | --- | --- | --- |
| e621.net | 部分。第 0 页 HTTP 410。第 1、2 页上游有不同帖子，抽样无文件 URL，库默认过滤为空 | 部分。第 0 页 410。第 1 页有上游随机结果，抽样经库过滤为空 | 通过，显式从第 1 页开始。第 0 页 410 | 未配置，拼出无效 URL | 200，使用上游实际帖子 ID | 抽样无链接 |
| e926.net | 失败，Cloudflare 403 | 同左 | Cloudflare 403 | 未配置，拼出无效 URL | 403，Cloudflare，测试 ID 1 | 未验证 |
| hypnohub.net | 通过 | 通过，库本地打乱 | 通过，XML 回退解析 | 通过，71 | 200 | 200 / 200 / 200 |
| danbooru.donmai.us | 通过，显式从第 1 页开始。第 0、1 页重复 | 通过 | 通过，显式从第 1 页开始。第 0、1 页重复 | 通过，77535（`cat rating:g`） | 200 | 200 / 200 / 200 |
| konachan.com | 失败，Cloudflare 403 | 同左 | Cloudflare 403 | Cloudflare 403 | 403，Cloudflare，测试 ID 1 | 未验证 |
| konachan.net | 通过，显式从第 1 页开始。第 0、1 页重复 | 通过 | 部分。上游首页含空名称记录，第 2 页有不同且非空的名称 | 通过，3863 | 200 | 200 / 200 / 200 |
| yande.re | 通过，显式从第 1 页开始。第 0、1 页重复 | 部分。第 0 页上游返回 0 条，第 1 页返回 1 条（请求 2 条） | 部分。上游首页含空名称记录，第 2 页有不同且非空的名称 | 通过，6129 | 200 | 200 / 200 / 200 |
| gelbooru.com | 失败，匿名 HTTP 401 | 同左 | 匿名 401 | 匿名 401 | 200，测试 ID 1 | 未验证 |
| rule34.xxx | 失败。API 用 HTTP 200 返回缺少认证的错误，库随后抛出类型错误 | 同样缺少认证，库在打乱时抛错 | 同样缺少认证，库返回一个无名称的标签对象 | 上游提示缺少认证 | 403，Cloudflare，测试 ID 1 | 未验证 |
| safebooru.org | 通过 | 通过，库本地打乱 | 通过，XML 回退解析 | 通过，40925 | 200 | 200 / 200 / 200 |
| tbib.org | 通过 | 通过，库本地打乱 | 通过，XML 回退解析 | 未配置，拼出无效 URL | 200 | 200 / 抽样无链接 / 抽样无链接 |
| xbooru.com | 通过 | 通过，库本地打乱 | 通过，XML 回退解析 | 通过，116 | 200 | 200 / 200 / 200 |
| rule34.paheal.net | 通过，显式从第 1 页开始。第 0、1 页重复 | 通过，库本地打乱 | 未配置 | 通过，497（`cat`） | 200 | 200 / 抽样无链接 / 200 |
| derpibooru.org | 搜索通过。`nextPage()` 从上游第 1 页跳至第 3 页 | 失败，请求漏发 `sf=random`，返回与普通搜索相同的 ID | 未配置 | 通过，9979（`safe,cat`） | 200 | 200（首次超时，重试通过） / 200 / 200 |
| realbooru.com | 失败。HTTP 200 的 XML 响应明确报告 API 离线，库另抛 JSON 解析错误 | 同左 | 未配置 | 未配置，拼出无效 URL | 200，测试 ID 1 | 未验证 |

## 原因与复核证据

- **e621 的分页和过滤**。默认搜索、随机及顶层标签接口传 `page=0`，上游返回 HTTP 410 和 `Invalid page number.`。改传 `page=1` 后标签和标签翻页通过。使用 `cat` 时，上游搜索第 1 页给出 ID `6903837`、`6903812`，第 2 页给出另外两个 ID。实例传入 `showUnavailable: true` 可看到帖子元数据，但抽样的原图、样图、缩略图 URL 均为空，默认搜索因此返回空数组。库将 `rating:s` 改写为 `rating:safe`；本次用后者搜索为空，直接发原生 `rating:s` 可拿到安全评级的元数据。
- **第 0、1 页重复**。Danbooru、Konachan.net、Yande.re 和 Paheal 用 `page=0` 开始时，首次 `nextPage()` 返回相同帖子 ID。从 `page=1` 开始可翻至第 2 页。Danbooru 标签分页也复现相同行为。Konachan.net 和 Yande.re 复测发现各自标签首页第一条的名称由上游返回空字符串，库原样保留。第 2 页的两条标签名称均非空。
- **Derpibooru 分页、随机和参数转发**。`Derpibooru.search()` 增加页码后把上游页码写入结果，`SearchResults.nextPage()` 又加一，再进入 `search()` 时累计跳过一页。调用实例 `search(..., {page: 1})` 已验证会请求上游第 2 页。随机分支把配置值与字面量 `'string'` 比较，而配置值是 `sf=random`。抓到的顶层随机请求没有该参数，同时多发了 `key=undefined`。此外上游搜索收到 `limit=2` 仍返回 15 条，库在本地截为 2 条。
- **`showUnavailable` 的覆盖范围**。普通实例的过滤开关在 e621 的无文件 URL 样本上得到正反验证。静态检查发现，顶层 `search()` 没有转发该选项，Derpibooru 实例也没有读取它。其他站点没有逐一找到不可用帖子样本验证该开关。
- **未配置的功能**。e621、e926、TBIB、Realbooru 在项目中没有计数端点。调用 `postCount()` 时，库仍把 `undefined` 拼入 URL，并在联网前失败。Paheal、Derpibooru、Realbooru 缺少标签端点，库直接报不支持。此结论覆盖当前项目实现。
- **认证和挑战页**。Gelbooru 的 DAPI 三类调用均返回 HTTP 401。Rule34.xxx 的 DAPI 响应明确要求认证，但 HTTP 状态为 200，导致普通搜索、随机和标签解析出现不同的二次错误。e926 和 Konachan.com 回包带 `cf-mitigated: challenge`，第 1 页复测依然是 403。浏览器挑战结果与请求环境相关。
- **结果对象本地功能**。9 个能直接获得有效搜索结果的源，对首条帖子已有标签抽查 `tagged()` 和 `blacklist()`，两组条数加总与原结果一致。帖子页面列仅反映 HTTP 可达性。Gelbooru、Realbooru 的 200 使用固定 ID 1，未校验页面正文。媒体列基于首条抽样，不代表同站所有帖子都提供样图和缩略图。

## 仓库测试

`tsx --test` 共 79 条，42 通过、5 失败、32 跳过。5 个失败均为 e621 第 0 页 HTTP 410。由于标签测试导入了搜索测试模块，搜索用例在该次执行中注册了两次。`tsc --noEmit` 通过。Biome 检查通过，提示配置 schema 2.3.13 与 CLI 2.4.4 不一致。

相关实现：[`sites.json`](src/sites.json)、[`Booru.ts`](src/boorus/Booru.ts)、[`Derpibooru.ts`](src/boorus/Derpibooru.ts)、[`SearchResults.ts`](src/structures/SearchResults.ts)、[`Constants.ts`](src/Constants.ts)、[`index.ts`](src/index.ts)。

## 拒绝访问的源与 API 凭证

| 源 | API 认证 | 当前项目支持情况 |
| --- | --- | --- |
| Gelbooru | 查询参数 `api_key`、`user_id`，在账户选项中查看 | 支持。匿名 401 后可用这组凭证复测搜索、随机、标签和计数。[官方 API 文档](https://gelbooru.com/index.php?id=18780&page=wiki&s=view) |
| Rule34.xxx | 查询参数 `api_key`、`user_id`，在账户选项中申请密钥 | 支持，参数发往 `api.rule34.xxx`。详情页访问的是 `rule34.xxx`，仍需单独验证。[官方 API 文档](https://api.rule34.xxx/) |
| e926 | e621/e926 API 支持用户名和 API Key。HTTP Basic 使用请求头，也支持 `login`、`api_key` 查询参数 | 支持查询参数，公开入口没有自定义认证请求头。匿名测试收到 Cloudflare 挑战，尚未确认认证请求能到达 API。[e926 API 入口](https://e926.net/help/api) · [e621ng 认证实现](https://github.com/e621ng/e621ng/blob/master/app/logical/session_loader.rb#L92-L106) · [OpenAPI 认证说明](https://e621.wiki/authentication/) |
| Konachan.com | 官方 Moebooru 文档列出 `login`、`password_hash`。帖子和标签列表文档未要求登录 | 支持透传参数。匿名测试收到 Cloudflare 挑战，尚无证据表明添加账户凭证会恢复读取。[官方 API 文档](https://www.konachan.com/help/api) |

实例入口用 `forSite(site, credentials)`，顶层 `search()`、`tagList()`、`postCount()` 各自接收 `{ credentials }`。字段值使用字符串。通过模拟 HTTP 检查了 22 次调用，确认四个站点的凭证字段和转义后的值进入各自配置的请求 URL。环境中未提供真实凭证，认证后的上游状态仍待实测。Realbooru 的响应指向 API 离线，e621 的 HTTP 410 指向页码错误。

真实密钥应从调用端环境变量读取。凭证会出现在请求 URL 中，请避免输出完整请求 URL，包括 `getSearchUrl()`、`getTagListUrl()` 和 `getPostCountUrl()` 的结果。

## 使用真实凭证复测

2026-12-04（北京时间）。从本地 `.env` 读取四站凭证，请求同站 HTTPS API，记录仅保留响应状态及结果结构。

| 源 | 搜索 / 搜索翻页 | 随机搜索 | 标签 / 标签翻页 | 帖子计数 |
| --- | --- | --- | --- | --- |
| Gelbooru | 通过。只查 `cat`，前后页 ID 不同，返回文件 URL | 通过，返回 2 条 | 默认失败。上游 HTTP 200，`tag` 数组有 2 条带名称的记录，库却把外层对象构造成一个无名称的标签 | 通过，`cat` 样本 129705 |
| Rule34.xxx | 通过。只查 `cat`，前后页 ID 不同，返回文件 URL | 通过，返回 2 条 | 通过，XML 正常解析，两页 ID 不同 | 通过，`cat` 样本 464405 |
| e926 | 失败，Cloudflare 403 | 同左 | 同左 | 项目未配置 |
| Konachan.com | 失败，Cloudflare 403 | 同左 | 同左 | 同左 |

- Gelbooru 与 Rule34.xxx 的 `api_key`、`user_id` 已通过真实请求验证。两站的 `cat rating:safe` 探测均返回零结果，`cat` 查询验证了 API 可用性。无评级条件的查询可能返回成人内容，本次只检查 API 数据结构和链接字段。
- e926 用 `login`、`api_key` 查询参数复测搜索、随机与标签，另对搜索复测 HTTP Basic。两种认证方式都收到带 `cf-mitigated: challenge` 的 HTTP 403。此结果无法验证站点是否接受密钥。
- Konachan.com 使用 `login=<用户名>&api_key=<账户密钥>` 作为候选格式探测，四类请求仍收到 Cloudflare 403，无法确认该格式。现有官方文档列出的格式是 `login=<用户名>&password_hash=<加盐 SHA-1 密码哈希>`；账户 API Key 能否替代该密码哈希尚未证实。 [Konachan API 文档](https://www.konachan.com/help/api)
- Gelbooru 标签可用现有接口临时读取 XML。以 `forSite('gelbooru', { ...credentials, json: '0' })` 调用 `tagList()`，实测两页各返回两个带名称的标签，ID 不同。默认 JSON 的问题位于 `parseTagListResult()` 对外层对象的处理。
- Gelbooru 实际帖子详情页 HEAD 为 200。三种媒体链接直接 HEAD 均返回 HTML；使用携带站点 Referer 的范围 GET 复核，三种都返回 HTTP 206 和 `image/jpeg`。Rule34.xxx 的实际帖子详情页 HEAD 仍是 Cloudflare 403，三种媒体链接 HEAD 均返回 HTTP 200 和图片类型。

## Chrome 会话与 curl 对照

2026-12-04（北京时间）。使用相同搜索 URL，对比 Chrome 当前会话的直接导航与不带 Cookie 的 curl。Chrome 按域名使用其现有 Cookie。未导出、记录或向 curl 注入浏览器会话凭证。

| 域名 | Chrome 当前会话 | curl |
| --- | --- | --- |
| e926.net | 返回 JSON，1 条帖子 | HTTP 403，`cf-mitigated: challenge`，HTML |
| konachan.com | 返回 JSON，1 条帖子 | HTTP 403，`cf-mitigated: challenge`，HTML |
| konachan.net | 返回 JSON，1 条帖子 | HTTP 200，JSON |

[Cloudflare 官方文档](https://developers.cloudflare.com/cloudflare-challenges/challenge-types/challenge-pages/detect-response/)确认该响应头标识挑战页。Chrome 中已确认打开的 Konachan 账户设置页位于 `konachan.net`，`konachan.com` 的账户登录状态未确认。两种客户端之间也存在浏览器、请求头和网络路径差异，结果无法单独归因于 Cookie 或确定触发挑战的站点规则。

## Konachan API Key 参数确认

2026-12-04（北京时间）。`konachan.com` 与 `konachan.net` 的 Chrome 登录会话均可打开各自的 API Key 设置页。旧帮助页的 `login` + `password_hash` 是密码哈希登录方式。Moebooru 的 API Key 分支读取 **`username` + `api_key`**，并在凭证错误时返回 403。 [站点帮助页](https://konachan.com/help/api) · [Moebooru 认证实现](https://github.com/moebooru/moebooru/blob/master/app/controllers/application_controller.rb#L30-L46)

- **Konachan.net**。使用 `.env` 中已保存的该站密钥，映射为 `username=konachan_login` 和 `api_key=konachan_api_key` 的实际值。无 Cookie 的同端点对照中，匿名请求为 HTTP 200，故意错误的密钥为 HTTP 403（无 Cloudflare challenge 标记），真实密钥为 HTTP 200 且返回帖子。
- **Konachan.com**。Chrome 当前会话在同一公开搜索端点上，无认证查询参数时返回 JSON，附上无效的 `username` + `api_key` 后显示 HTTP 403，未见 Cloudflare 挑战页面。这支持线上识别该参数组合。尚未对该域单独验证有效的本域 API Key，也未确认两个域的密钥能否通用。
- **项目接入**。现有 `forSite('kcom', { username, api_key })` 和 `forSite('knet', { username, api_key })` 支持透传，无需修改库代码。正确参数与 Node 客户端遭遇的 Cloudflare 挑战是两个独立问题。

## 用户实测 curl 携带 Cloudflare 验证 Cookie

2026-12-04，用户在此前的无 Cookie 对照基础上，使用 curl 携带各站浏览器会话的 `cf_clearance` 复测：

| 域名 | 无 Cookie 的 curl | 携带 `cf_clearance` 的 curl |
| --- | --- | --- |
| e926.net | HTTP 403，Cloudflare 挑战 | 用户确认可以访问 |
| konachan.com | HTTP 403，Cloudflare 挑战 | 用户确认仍无法访问，具体状态码与响应头未提供 |

本次结果表明，e926.net 在该次测试条件下接受了带验证 Cookie 的 curl 请求。Konachan.com 的失败原因仍未确定，现有观察不足以判断该站是否要求浏览器指纹严格一致。报告未记录 Cookie 值。

## 2026-12-05 修复后复测

| 源 | 修复及验证 |
| --- | --- |
| e621.net | 第 0 页映射为第 1 页，分页继续到第 2 页。支持新版 `files` 和 `stats` 以及旧格式。在线验证普通搜索、随机、标签翻页、文件 URL 和尺寸均可用。新增计数，安全评级 `cat` 返回 99975。 |
| e926.net | 共用 e621 的分页、评级和媒体字段修复，并配置计数。库的这轮实测搜索和计数均收到 Cloudflare 403。 |
| Danbooru、Konachan.net、Yande.re、Paheal | 在线验证默认搜索第 1 页及 `nextPage()` 第 2 页返回不同帖子，显式第 1 页保留原行为。Konachan.net、Yande.re 的标签页跳过上游空名称，复测首页各返回 1 条有效标签，第 2 页各返回 2 条。 |
| Gelbooru | 用已有凭证在线验证默认 JSON 标签和标签翻页均可用。旧 `rating:safe` 转为当前的 `rating:general`，在线查询返回 2 条评级为 `g` 的帖子。 [Gelbooru 搜索文档](https://gelbooru.com/index.php?id=25921&page=wiki&s=view) |
| Rule34.xxx | 实测匿名搜索直接报告上游缺少认证的原因；离线回归覆盖随机及标签的同类错误。 |
| TBIB | 新增 XML 帖子计数，在线验证安全评级 `cat` 返回 59552。 |
| Derpibooru | 随机搜索发送 `sf=random`，请求使用 `per_page`，第 0、1 页对应上游第 1、2 页。搜索转发 `showUnavailable`，API Key 正确编码。新增标签及标签翻页，在线确认标签有名称和帖子数。 |
| Konachan.com | 应用一基分页。在线搜索仍收到 Cloudflare 403，库直接报告挑战。 |
| Realbooru | 上游仍返回 HTTP 200 加 XML 离线声明。库现在报告上游原因；未配置计数的源返回明确的不支持错误。 |

Paheal 的通用标签列表匿名请求返回 HTTP 500，当前仍不支持。e621/e926 的计数可能达到上游设定的上限。 [e621ng 计数实现](https://github.com/e621ng/e621ng/blob/master/app/controllers/posts_controller.rb#L55-L66)
