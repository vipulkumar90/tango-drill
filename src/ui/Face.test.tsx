import { expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { Ruby } from './Face'

it('rt is a direct child of ruby so the reading sits above the kanji', () => {
  expect(renderToStaticMarkup(<Ruby kanji="雰囲気" reading="ふんいき" />)).toBe(
    '<ruby>雰囲気<rt>ふんいき</rt></ruby>',
  )
  expect(renderToStaticMarkup(<Ruby kanji="伸ばす" reading="のばす" />)).toBe(
    '<ruby>伸<rt>の</rt>ばす</ruby>',
  )
})
