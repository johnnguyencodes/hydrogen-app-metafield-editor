import { describe, it, expect } from 'vitest'
import { formatAperture, formatShutter, stripQuery } from './format'

describe('formatAperture', () => {
  it('formats f8 -> f/8', () => {
    expect(formatAperture('f8')).toBe('f/8')
  })

  it('formats f1-8 -> f/1.8', () => {
    expect(formatAperture('f1-8')).toBe('f/1.8')
  })

  it('formats f56 -> f/5.6', () => {
    expect(formatAperture('f56')).toBe('f/5.6')
  })

  it('formats f28 -> f/2.8', () => {
    expect(formatAperture('f28')).toBe('f/2.8')
  })

  it('formats f16 -> f/16', () => {
    expect(formatAperture('f16')).toBe('f/16')
  })

  it('returns undefined for unknown', () => {
    expect(formatAperture('unknown')).toBeUndefined()
  })

  it('returns undefined for unknown aperture code', () => {
    expect(formatAperture('f99')).toBeUndefined()
  })
})

describe('formatShutter', () => {
  it('formats 1-640s -> 1/640', () => {
    expect(formatShutter('1-640s')).toBe('1/640')
  })

  it('formats 1-3s -> 1/3', () => {
    expect(formatShutter('1-3s')).toBe('1/3')
  })

  it('returns undefined for unknown', () => {
    expect(formatShutter('unknown')).toBeUndefined()
  })
})

describe('stripQuery', () => {
  it('strips query params', () => {
    expect(stripQuery('https://example.com/img.jpg?v=1')).toBe('https://example.com/img.jpg')
  })

  it('returns url unchanged without query', () => {
    expect(stripQuery('https://example.com/img.jpg')).toBe('https://example.com/img.jpg')
  })
})