import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { forSite, Post } from '../src/index'

const original = 'https://example.test/original.png'
const sample = 'https://example.test/sample.jpg'
const preview = 'https://example.test/preview.webp'
const board = forSite('e621')

describe('e621 post media', () => {
  it('reads the current media, score, tags, and timestamp fields', () => {
    const post = new Post(
      {
        id: 1,
        rating: 's',
        created_at: '2026-12-05T00:00:00Z',
        tags: ['cat'],
        stats: { score: { total: 0 } },
        files: {
          original: { url: original, width: 1200, height: 800 },
          sample: { jpg: sample, width: 850, height: 566 },
          preview: { jpg: null, webp: preview, width: 256, height: 170 },
        },
      },
      board,
    )

    assert.equal(post.available, true)
    assert.deepEqual(
      [post.fileUrl, post.width, post.height],
      [original, 1200, 800],
    )
    assert.deepEqual(
      [post.sampleUrl, post.sampleWidth, post.sampleHeight],
      [sample, 850, 566],
    )
    assert.deepEqual(
      [post.previewUrl, post.previewWidth, post.previewHeight],
      [preview, 256, 170],
    )
    assert.equal(post.score, 0)
    assert.deepEqual(post.tags, ['cat'])
    assert.equal(post.createdAt?.toISOString(), '2026-12-05T00:00:00.000Z')
  })

  it('retains legacy media support and marks deleted current posts unavailable', () => {
    const legacy = new Post(
      {
        file: { url: original },
        sample: { url: sample },
        preview: { url: preview },
        score: { total: 2 },
      },
      board,
    )
    assert.deepEqual(
      [legacy.fileUrl, legacy.sampleUrl, legacy.previewUrl],
      [original, sample, preview],
    )
    assert.equal(legacy.score, 2)

    const deleted = new Post(
      { flags: { deleted: true }, files: { original: { url: original } } },
      board,
    )
    assert.equal(deleted.available, false)
    assert.equal(deleted.fileUrl, null)
  })
})
