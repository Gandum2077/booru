const { checkLibraryCookies } = require('./cookies')

function check(condition, message) {
  if (!condition) throw new Error(message)
}

function firstPost(booru, results, limit) {
  check(results instanceof booru.SearchResults, '结果应为 SearchResults')
  check(results.length > 0 && results.length <= limit, '帖子数量超出预期')
  check(results.posts.length === results.length, '帖子集合的长度不一致')
  const post = results.first
  check(post instanceof booru.Post && /^\d+$/.test(post.id), '帖子 ID 无效')
  check(
    post.available && /^https?:\/\//.test(post.fileUrl),
    '帖子没有可用的媒体地址',
  )
  check(Array.isArray(post.tags), '帖子标签应为数组')
  return post
}

function firstTag(results, limit) {
  check(Array.isArray(results), '标签列表应为数组')
  check(results.length > 0 && results.length <= limit, '标签数量超出预期')
  const tag = results.first
  check(typeof tag?.name === 'string' && tag.name.trim(), '标签缺少名称')
  check(
    Number.isSafeInteger(Number(tag.count)) && Number(tag.count) >= 0,
    '标签帖子数无效',
  )
  return tag
}

async function expectBooruError(booru, operation, message) {
  try {
    await operation()
  } catch (error) {
    check(error instanceof booru.BooruError, '调用应抛出 BooruError')
    check(message.test(error.message), `错误消息应匹配 ${message}`)
    return
  }
  throw new Error('调用应抛出 BooruError')
}

const safeDerpiTags = ['safe', 'cat']

const featureChecks = [
  {
    title: '站点配置、别名与 URL',
    async run(booru) {
      const board = booru.forSite('sb')
      check(
        booru.resolveSite('safebooru') === 'safebooru.org',
        '无法解析 Safebooru 别名',
      )
      check(
        board.domain === 'safebooru.org' && !board.site.nsfw,
        'Safebooru 配置有误',
      )
      check(
        booru.forSite('derpi') instanceof booru.Derpibooru,
        '未加载 Derpibooru 专用适配',
      )
      check(
        board.postView(123) ===
          `https://${board.domain}${board.site.api.postView}123`,
        '帖子地址生成有误',
      )
      check(
        /(?:[?&])pid=2(?:&|$)/.test(board.getSearchUrl({ page: 2 })),
        '搜索地址未保留页码',
      )
      check(
        /(?:[?&])limit=3(?:&|$)/.test(board.getTagListUrl({ limit: 3 })),
        '标签地址未保留数量',
      )
      return `已加载 ${Object.keys(booru.sites).length} 个站点的配置`
    },
  },
  {
    title: '帖子归一化与结果筛选',
    async run(booru) {
      const board = booru.forSite('sb')
      const post = new booru.Post(
        {
          id: 123,
          file_url: 'https://example.test/original.png',
          sample_url: 'https://example.test/sample.png',
          preview_url: 'https://example.test/preview.png',
          width: '320',
          height: '200',
          tags: 'cat pet',
          rating: 'safe',
          created_at: '2024-01-01T00:00:00Z',
        },
        board,
      )
      const deleted = new booru.Post(
        {
          id: 124,
          file_url: 'https://example.test/deleted.png',
          tags: 'dog pet',
          is_deleted: true,
        },
        board,
      )
      check(
        post.id === '123' && post.width === 320 && post.height === 200,
        'ID 或尺寸未归一化',
      )
      check(
        post.tags.join(',') === 'cat,pet' && post.rating === 's',
        '标签或评级未归一化',
      )
      check(
        post.available &&
          post.fileUrl?.endsWith('/original.png') &&
          post.sampleUrl?.endsWith('/sample.png') &&
          post.previewUrl?.endsWith('/preview.png'),
        '媒体字段未归一化',
      )
      check(
        post.postView === board.postView(post.id),
        '帖子地址与所属站点不一致',
      )
      check(
        post.createdAt?.toISOString() === '2024-01-01T00:00:00.000Z',
        '发布时间未归一化',
      )
      check(
        !deleted.available && deleted.fileUrl === null,
        '已删除帖子应标为不可用',
      )
      const results = new booru.SearchResults(
        [post, deleted],
        ['pet'],
        { page: 0 },
        board,
      )
      check(results.tagged('CAT').first === post, '按标签筛选有误')
      const filtered = results.blacklist('dog')
      check(filtered.length === 1 && filtered.first === post, '排除标签有误')
      return '已检查媒体字段、日期、不可用状态与标签筛选'
    },
  },
  {
    title: 'Derpibooru JSON 搜索与帖子分页',
    async run(booru) {
      const first = await booru.search('derpi', safeDerpiTags, { limit: 2 })
      const post = firstPost(booru, first, 2)
      const second = await first.nextPage()
      const nextPost = firstPost(booru, second, 2)
      check(first.page === 0 && second.page === 1, '帖子结果没有前进一页')
      check(
        second.booru === first.booru && post.id !== nextPost.id,
        '分页结果重复或丢失所属站点',
      )
      return `第 ${first.page} 页 ${first.length} 条，第 ${second.page} 页 ${second.length} 条`
    },
  },
  {
    title: 'Safebooru XML 搜索',
    async run(booru) {
      const board = booru.forSite('sb')
      // Safebooru's DAPI serves XML when the JSON query flag is omitted.
      const { api } = board.site
      check(
        api.postCount && !api.postCount.includes('json=1'),
        '配置缺少 XML 帖子端点',
      )
      board.site.api = { ...api, search: api.postCount }
      board.site.type = 'xml'
      const results = await board.search('cat', { limit: 2 })
      firstPost(booru, results, 2)
      return `XML 正文解析出 ${results.length} 条帖子`
    },
  },
  {
    title: 'Safebooru 标签列表与分页',
    async run(booru) {
      const first = await booru.tagList('sb', { limit: 3 })
      const tag = firstTag(first, 3)
      const second = await first.nextPage()
      const nextTag = firstTag(second, 3)
      check(first.page === 0 && second.page === 1, '标签结果没有前进一页')
      check(
        second.booru === first.booru && tag.name !== nextTag.name,
        '分页结果重复或丢失所属站点',
      )
      return `第 ${first.page} 页 ${first.length} 个标签，第 ${second.page} 页 ${second.length} 个标签`
    },
  },
  {
    title: 'Derpibooru 站点随机搜索',
    async run(booru) {
      const board = booru.forSite('derpi')
      check(board.site.random === 'sf=random', '站点随机参数未配置')
      const results = await board.search(safeDerpiTags, {
        limit: 2,
        random: true,
      })
      firstPost(booru, results, 2)
      check(results.options.random === true, '结果未保留随机搜索选项')
      return `随机搜索返回 ${results.length} 条帖子`
    },
  },
  {
    title: 'Safebooru 本地随机搜索',
    async run(booru) {
      const board = booru.forSite('sb')
      check(board.site.random === false, 'Safebooru 应使用本地随机抽样')
      const results = await board.search('cat', { limit: 2, random: true })
      firstPost(booru, results, 2)
      check(
        results.options.random === true && results.options.limit === 2,
        '结果未保留随机或数量选项',
      )
      return `本地抽样返回 ${results.length} 条帖子`
    },
  },
  {
    title: 'Derpibooru JSON 帖子计数',
    async run(booru) {
      const count = await booru.postCount('derpi', safeDerpiTags)
      check(Number.isSafeInteger(count) && count > 0, '应返回正整数帖子数')
      return `帖子总数 ${count}`
    },
  },
  {
    title: 'Safebooru XML 帖子计数',
    async run(booru) {
      const count = await booru.forSite('sb').getPostCount('cat')
      check(
        Number.isSafeInteger(count) && count > 0,
        '应从 XML 属性读出正整数帖子数',
      )
      return `帖子总数 ${count}`
    },
  },
  {
    title: 'API 凭据查询参数编码',
    async run(booru) {
      const dummy = 'fixture+&='
      const board = booru.forSite('derpi', { token: dummy })
      const urls = [
        board.getSearchUrl({ tags: safeDerpiTags, page: 1, limit: 2 }),
        board.getTagListUrl({ page: 1, limit: 2 }),
        board.getPostCountUrl({ tags: safeDerpiTags }),
      ]
      for (const url of urls) {
        const query = (url.split('?')[1] ?? '').split('&')
        check(
          query.includes(`key=${encodeURIComponent(dummy)}`),
          '虚拟凭据未按预期编码',
        )
        check(!/(?:[?&])token=/.test(url), '凭据参数未映射为站点要求的名称')
      }
      check(
        /(?:[?&])q=safe%2Ccat(?:&|$)/.test(urls[0]),
        '搜索标签未按站点格式编码',
      )
      check(/(?:[?&])page=2(?:&|$)/.test(urls[0]), '搜索页码未转换为上游页码')
      return '已离线核对搜索、标签与计数三种 URL 的虚拟凭据'
    },
  },
  {
    title: '参数错误、站点限制与 Cookie',
    async run(booru) {
      const board = booru.forSite('sb')
      await expectBooruError(
        booru,
        () => booru.forSite('example.invalid'),
        /Site not supported/,
      )
      await expectBooruError(
        booru,
        () => board.postView('invalid'),
        /Not a valid id/,
      )
      await expectBooruError(
        booru,
        () => booru.postCount('realbooru', 'cat'),
        /does not support post counts/,
      )
      await expectBooruError(
        booru,
        () => booru.tagList('realbooru'),
        /does not support tag listing/,
      )
      checkLibraryCookies(booru)
      return '已核对参数、站点功能和 Cookie 校验'
    },
  },
].map(({ title, run }) => ({
  title,
  async run() {
    return run(require('./booru'))
  },
}))

module.exports = { featureChecks }
