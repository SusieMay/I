import { describe, expect, it, vi, afterEach } from 'vitest'
import { requestSso } from './sso'

describe('requestSso', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('przyjmuje tokeny sesji zamiast hasła', async () => {
    vi.spyOn(window.parent, 'postMessage').mockImplementation(() => {})

    const pending = requestSso(100)
    window.dispatchEvent(new MessageEvent('message', {
      data: { type: 'a-sso', accessToken: 'access', refreshToken: 'refresh' },
      origin: 'https://susiemay.github.io',
    }))

    await expect(pending).resolves.toBeNull()
  })
})
