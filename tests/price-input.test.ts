import { describe, expect, it } from 'vitest'
import { parseEnv } from '../src/env'
import { wholeNumber } from '../src/store/schemas'
import { testEnv } from './env'
import { currencyDecimals, moneyText, priceText, readPrice } from '../src/admin/price-input'

const amount = (text: string, decimals: number, min = 0) => readPrice(text, decimals, min)

describe('readPrice', () => {
  it('turns a typed price into the smallest unit', () => {
    for (const [text, cents] of [['18', 1800], ['18.5', 1850], ['18.00', 1800], [' 18.05 ', 1805], ['0.50', 50], ['1.10', 110], ['4.35', 435], ['19999.99', 1999999]] as const) {
      expect(amount(text, 2), text).toEqual({ amount: cents })
    }
  })

  it('follows the number of decimals of the currency', () => {
    expect(amount('1800', 0)).toEqual({ amount: 1800 })
    expect(amount('1.234', 3)).toEqual({ amount: 1234 })
    expect(amount('18', 3)).toEqual({ amount: 18000 })
  })

  it('refuses what it cannot read, and shows the expected form', () => {
    for (const text of ['18,00', '$18', '18 USD', '-1', '+18', 'abc', '1 800', '18.', '.5', '1.2.3', '1e3', '0x10', 'Infinity']) {
      expect(amount(text, 2), text).toEqual({ problem: 'Type a price such as 18.00, with a dot for decimals and no currency sign.' })
    }
    expect(amount('18,000', 3)).toEqual({ problem: 'Type a price such as 18.000, with a dot for decimals and no currency sign.' })
    expect(amount('¥18', 0)).toEqual({ problem: 'Type a price such as 18, in whole numbers and with no currency sign.' })
    expect(amount('  ', 2)).toEqual({ problem: 'Type a price such as 18.00.' })
  })

  it('refuses too many decimals instead of rounding', () => {
    expect(amount('18.005', 2)).toEqual({ problem: 'Use at most 2 decimals, such as 18.00.' })
    expect(amount('18.000', 2)).toEqual({ problem: 'Use at most 2 decimals, such as 18.00.' })
    expect(amount('1.2345', 3)).toEqual({ problem: 'Use at most 3 decimals, such as 18.000.' })
    expect(amount('18.0', 0)).toEqual({ problem: 'This currency has no decimals. Type a whole number, such as 18.' })
  })

  it('refuses a price under the lowest, or too large to hold exactly', () => {
    expect(amount('0.49', 2, 50)).toEqual({ problem: 'The lowest price is 0.50.' })
    expect(amount('49', 0, 50)).toEqual({ problem: 'The lowest price is 50.' })
    expect(amount('99999999999999999', 2)).toEqual({ problem: 'This price is too large.' })
  })
})

describe('priceText', () => {
  it('writes a stored amount the way it is typed', () => {
    expect(priceText(1805, 2)).toBe('18.05')
    expect(priceText(50, 2)).toBe('0.50')
    expect(priceText(1800, 0)).toBe('1800')
    expect(priceText(1234, 3)).toBe('1.234')
  })

  it('writes nothing for no price', () => {
    for (const value of [undefined, null, Number.NaN, 18.5, '1800']) expect(priceText(value, 2)).toBe('')
  })
})

it('counts decimals as Stripe does, also where Intl says something else', () => {
  expect(['usd', 'jpy', 'huf', 'cop', 'idr', 'krw'].map(currencyDecimals)).toEqual([2, 0, 2, 2, 2, 0])
})
it('refuses a currency the store cannot price as Stripe does', () => {
  const settings = (CURRENCY: string) => () => parseEnv({ ...testEnv, CURRENCY })
  for (const code of ['isk', 'ugx', 'kwd', 'bhd', 'jod', 'omr', 'tnd']) expect(settings(code), code).toThrow('CURRENCY')
  for (const code of ['usd', 'jpy', 'huf']) expect(settings(code), code).not.toThrow()
})

describe('moneyText', () => {
  it('writes a stored amount as money, with the decimals of its currency', () => {
    expect(moneyText(6500, 'usd')).toBe('$65.00')
    expect(moneyText(123405, 'usd')).toBe('$1,234.05')
    expect(moneyText(6500, 'jpy')).toBe('¥6,500')
    expect(moneyText(180500, 'huf')).toBe('HUF\u00a01,805.00')
  })
})

it('refuses a number too large to be stored exactly', () => {
  expect(wholeNumber(0)(Number.MAX_SAFE_INTEGER)).toBe(true)
  for (const value of [Number.MAX_SAFE_INTEGER + 1, 1e20, 1.5, -1]) expect(wholeNumber(0)(value), String(value)).toMatch(/whole number/)
})
