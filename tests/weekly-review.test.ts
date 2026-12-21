import { describe, expect, it } from 'vitest'
import { notifyTexts } from '../worker/intraday'
import { weekOf } from '../scripts/weekly-review'

describe('每週復盤', () => {
  it('weekOf：週內任一天都回到同一個週一～週五', () => {
    expect(weekOf('20261218')).toEqual({ from: '20261214', to: '20261218' })
    expect(weekOf('20261214')).toEqual({ from: '20261214', to: '20261218' })
    expect(weekOf('20261219')).toEqual({ from: '20261214', to: '20261218' }) // 週六
    expect(weekOf('20261220')).toEqual({ from: '20261214', to: '20261218' }) // 週日
    expect(weekOf('20261221')).toEqual({ from: '20261221', to: '20261225' })
    expect(weekOf('20270101')).toEqual({ from: '20261228', to: '20270101' }) // 跨年
  })

  it('/notify 內容檢查：1～5 則非空字串，每則最多 4900 字', () => {
    expect(notifyTexts('{"texts":["📋 本週復盤"]}')).toEqual(['📋 本週復盤'])
    expect(notifyTexts('{"texts":[]}')).toBeNull()
    expect(notifyTexts('{"texts":["a","b","c","d","e","f"]}')).toBeNull()
    expect(notifyTexts('{"texts":["  "]}')).toBeNull()
    expect(notifyTexts('{"texts":[1]}')).toBeNull()
    expect(notifyTexts(JSON.stringify({ texts: ['x'.repeat(4901)] }))).toBeNull()
    expect(notifyTexts('不是 JSON')).toBeNull()
    expect(notifyTexts('{"text":"少了 s"}')).toBeNull()
  })
})
