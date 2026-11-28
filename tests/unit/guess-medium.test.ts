import { describe, expect, it } from 'vitest'
import { guessMedium } from '../../src/features/tags/guessMedium'

describe('guessMedium', () => {
  it('knows YouTube is video, short links included', () => {
    expect(guessMedium('https://www.youtube.com/watch?v=abc')).toBe('Video')
    expect(guessMedium('https://m.youtube.com/watch?v=abc')).toBe('Video')
    expect(guessMedium('https://youtu.be/abc')).toBe('Video')
  })

  it('knows ServiceNow Community is articles', () => {
    expect(
      guessMedium('https://www.servicenow.com/community/developer-articles/x/ta-p/123'),
    ).toBe('Article')
    expect(guessMedium('https://community.servicenow.com/community?id=x')).toBe('Article')
  })

  it('does not call the rest of servicenow.com community content', () => {
    expect(guessMedium('https://www.servicenow.com/docs/bundle/x')).toBeNull()
  })

  it('knows GitHub is a repo', () => {
    expect(guessMedium('https://github.com/someone/thing')).toBe('Repo')
  })

  it('says nothing about other sites or half-typed links', () => {
    expect(guessMedium('https://www.linkedin.com/posts/x')).toBeNull()
    expect(guessMedium('https://notyoutube.com/watch')).toBeNull()
    expect(guessMedium('https://www.yout')).toBeNull()
    expect(guessMedium('not a link')).toBeNull()
  })
})
