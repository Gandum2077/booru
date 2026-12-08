const { featureChecks } = require('./scripts/features')
const { makeCookieChecks, probeConfig } = require('./scripts/cookies')

const colors = {
  background: $color('#F2F4F8', '#111318'),
  panel: $color('#FFFFFF', '#1C2028'),
  text: $color('#182131', '#F0F3FA'),
  detail: $color('#556276', '#ABB7CC'),
  accent: $color('#1658B7', '#9BC5FF'),
  primary: $color('#1658B7', '#244A82'),
  secondary: $color('#E8F1FF', '#27364E'),
}
const states = {
  pending: ['待运行', colors.detail],
  running: ['运行中', colors.accent],
  pass: ['通过', $color('#146B46', '#80DAAD')],
  fail: ['失败', $color('#B22933', '#FF9FA4')],
  blocked: ['未判定', $color('#865307', '#F1C384')],
}

let config = null
let running = false
let lastRun = null
const makeRows = (checks) =>
  checks.map((check) => ({ ...check, state: 'pending', detail: '' }))
const groups = {
  功能: makeRows(featureChecks),
  Cookie: makeRows(makeCookieChecks(config)),
}

function data() {
  return Object.entries(groups).map(([title, rows]) => ({
    title,
    rows: rows.map(({ title, state, detail, elapsed }) => ({
      'case-title': { text: title },
      'case-state': { text: states[state][0], textColor: states[state][1] },
      'case-detail': {
        text: elapsed === undefined ? detail : `${detail} · ${elapsed} ms`,
      },
    })),
  }))
}

function refresh() {
  const rows = Object.values(groups).flat()
  const count = (state) => rows.filter((row) => row.state === state).length
  const completed = count('pass') + count('fail') + count('blocked')
  const progress = rows.find((row) => row.state === 'running')
  $('summary').text = running
    ? progress
      ? `正在测试 · ${progress.title}`
      : '正在测试…'
    : completed
      ? `通过 ${count('pass')} · 失败 ${count('fail')} · 未判定 ${count('blocked')}`
      : '选择一组测试开始'
  $('results').data = data()
  $('run-features').alpha = running ? 0.55 : 1
  $('run-cookies').alpha = running ? 0.55 : 1
}

function readableError(error) {
  return String(error?.message || error)
    .replace(/https?:\/\/[^\s）]+/gi, '[URL]')
    .replace(/booru_probe=[^\s;]+/gi, '[探针标记]')
    .slice(0, 240)
}

async function runGroup(group) {
  if (running) return
  const checks = group === 'Cookie' ? makeCookieChecks(config) : featureChecks
  running = true
  lastRun = new Date().toISOString()
  groups[group] = makeRows(checks)
  try {
    for (const row of groups[group]) {
      row.state = 'running'
      refresh()
      const start = Date.now()
      try {
        const result = await row.run()
        row.state = result?.state === 'blocked' ? 'blocked' : 'pass'
        row.detail =
          typeof result === 'string' ? result : (result?.detail ?? '')
      } catch (error) {
        row.state = 'fail'
        row.detail = readableError(error)
      }
      row.elapsed = Date.now() - start
    }
  } finally {
    running = false
    refresh()
  }
}

function copyReport() {
  const lines = ['Booru 实机测试', lastRun ?? '尚未运行']
  const ios = $device.info?.version ?? '未知'
  const jsbox = $app.info?.version ?? '未知'
  lines.push(`iOS ${ios} · JSBox ${jsbox}`)
  if (config) {
    const sameHost =
      config.a.replace(/:\d+$/, '') === config.b.replace(/:\d+$/, '')
    lines.push(`Cookie 探针 · ${sameHost ? '同主机不同端口' : '不同主机'}`)
  }
  for (const [group, rows] of Object.entries(groups)) {
    lines.push('', group)
    for (const row of rows) {
      const detail = row.detail ? ` · ${row.detail}` : ''
      const elapsed = row.elapsed === undefined ? '' : ` (${row.elapsed} ms)`
      lines.push(`[${states[row.state][0]}] ${row.title}${detail}${elapsed}`)
    }
  }
  if (typeof $clipboard.setTextLocalOnly === 'function') {
    $clipboard.setTextLocalOnly(lines.join('\n'))
  } else {
    $clipboard.text = lines.join('\n')
  }
  $ui.toast('已复制报告')
}

function button(id, title, layout, tapped, isPrimary = false) {
  return {
    type: 'button',
    props: {
      id,
      title,
      radius: 10,
      font: $font('bold', 15),
      bgcolor: isPrimary ? colors.primary : colors.secondary,
      titleColor: isPrimary ? $color('#FFFFFF') : colors.accent,
    },
    layout,
    events: { tapped },
  }
}

function configureProbe() {
  if (running) return

  function save() {
    try {
      config = probeConfig(
        $('origin-a').text,
        $('origin-b').text,
        $('origin-http').text,
      )
    } catch (error) {
      $ui.alert(error.message)
      return
    }
    groups.Cookie = makeRows(makeCookieChecks(config))
    $ui.pop()
  }

  const inputs = [
    ['origin-a', 'HTTPS 源 A', 'https://probe-a.example.com', config?.a],
    ['origin-b', 'HTTPS 源 B', 'https://probe-b.example.com', config?.b],
    [
      'origin-http',
      'HTTP 落点（可选）',
      'http://probe-a.example.com',
      config?.downgrade,
    ],
  ]
  $ui.push({
    props: { title: 'Cookie 探针', bgcolor: colors.background },
    views: [
      ...inputs.flatMap(([id, title, placeholder, text], index) => [
        {
          type: 'label',
          props: {
            text: title,
            textColor: colors.text,
            font: $font('bold', 15),
          },
          layout: (make, view) => {
            make.top.equalTo(view.super.safeArea.top).offset(18 + index * 74)
            make.left.right.equalTo(view.super.safeArea).inset(18)
            make.height.equalTo(20)
          },
        },
        {
          type: 'input',
          props: {
            id,
            text: text ?? '',
            placeholder,
            type: $kbType.url,
            font: $font(15),
            textColor: colors.text,
            bgcolor: colors.panel,
            radius: 9,
          },
          layout: (make, view) => {
            make.top.equalTo(view.super.safeArea.top).offset(42 + index * 74)
            make.left.right.equalTo(view.super.safeArea).inset(18)
            make.height.equalTo(42)
          },
          events: { returned: (sender) => sender.blur() },
        },
      ]),
      button(
        'save-probe',
        '保存配置',
        (make, view) => {
          make.top.equalTo($('origin-http').bottom).offset(16)
          make.left.right.equalTo(view.super.safeArea).inset(18)
          make.height.equalTo(44)
        },
        save,
        true,
      ),
      {
        type: 'label',
        props: {
          text: '使用你控制的探针服务。测试只发送临时标记，留空可清除设置。',
          lines: 0,
          font: $font(13),
          textColor: colors.detail,
        },
        layout: (make, view) => {
          make.top.equalTo($('save-probe').bottom).offset(12)
          make.left.right.equalTo(view.super.safeArea).inset(18)
        },
      },
    ],
  })
}

function resultTemplate() {
  return {
    props: { bgcolor: colors.panel },
    views: [
      {
        type: 'label',
        props: {
          id: 'case-state',
          align: $align.right,
          font: $font('bold', 13),
        },
        layout: (make) => {
          make.top.right.inset(14)
          make.width.equalTo(60)
          make.height.equalTo(21)
        },
      },
      {
        type: 'label',
        props: {
          id: 'case-title',
          font: $font('bold', 15),
          textColor: colors.text,
        },
        layout: (make) => {
          make.left.top.inset(14)
          make.right.equalTo($('case-state').left).offset(-8)
          make.height.equalTo(21)
        },
      },
      {
        type: 'label',
        props: {
          id: 'case-detail',
          lines: 0,
          font: $font(13),
          textColor: colors.detail,
        },
        layout: (make) => {
          make.top.equalTo($('case-title').bottom).offset(3)
          make.left.right.bottom.inset(14)
        },
      },
    ],
  }
}

$ui.render({
  props: { title: 'Booru 实机测试', bgcolor: colors.background, theme: 'auto' },
  events: { appeared: refresh },
  views: [
    {
      type: 'view',
      props: { id: 'controls', bgcolor: colors.panel, radius: 14 },
      layout: (make, view) => {
        make.top.left.right.equalTo(view.super.safeArea).inset(12)
        make.height.equalTo(152)
      },
      views: [
        {
          type: 'label',
          props: {
            id: 'summary',
            text: '选择一组测试开始',
            font: $font('bold', 16),
            textColor: colors.text,
          },
          layout: (make) => {
            make.top.left.right.inset(14)
            make.height.equalTo(22)
          },
        },
        button(
          'run-features',
          '运行功能',
          (make, view) => {
            make.top.equalTo($('summary').bottom).offset(12)
            make.left.inset(12)
            make.right.equalTo(view.super.centerX).offset(-4)
            make.height.equalTo(44)
          },
          () => runGroup('功能'),
          true,
        ),
        button(
          'run-cookies',
          '运行 Cookie',
          (make, view) => {
            make.top.equalTo($('run-features').top)
            make.right.inset(12)
            make.left.equalTo(view.super.centerX).offset(4)
            make.height.equalTo(44)
          },
          () => runGroup('Cookie'),
          true,
        ),
        button(
          'setup',
          '配置 Cookie 探针',
          (make, view) => {
            make.top.equalTo($('run-features').bottom).offset(6)
            make.left.inset(12)
            make.right.equalTo(view.super.centerX).offset(-4)
            make.height.equalTo(44)
          },
          configureProbe,
        ),
        button(
          'copy',
          '复制报告',
          (make, view) => {
            make.top.equalTo($('setup').top)
            make.right.inset(12)
            make.left.equalTo(view.super.centerX).offset(4)
            make.height.equalTo(44)
          },
          copyReport,
        ),
      ],
    },
    {
      type: 'list',
      props: {
        id: 'results',
        style: 1,
        selectable: false,
        autoRowHeight: true,
        estimatedRowHeight: 62,
        bgcolor: colors.background,
        template: resultTemplate(),
        data: data(),
      },
      layout: (make, view) => {
        make.top.equalTo($('controls').bottom).offset(8)
        make.left.right.bottom.equalTo(view.super.safeArea)
      },
    },
  ],
})
