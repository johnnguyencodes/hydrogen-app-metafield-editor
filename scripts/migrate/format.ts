const APERTURE_DISPLAY: Record<string, string> = {
  '1': '1',
  '2': '2',
  '4': '4',
  '5': '5',
  '8': '8',
  '9': '9',
  '10': '10',
  '11': '11',
  '12': '1.2',
  '13': '13',
  '14': '14',
  '16': '16',
  '18': '18',
  '20': '20',
  '22': '22',
  '25': '25',
  '28': '2.8',
  '29': '29',
  '32': '32',
  '35': '3.5',
  '45': '4.5',
  '56': '5.6',
  '63': '6.3',
  '71': '7.1',
}

export function formatAperture(raw: string): string | undefined {
  const fraction = /^f(\d+)-(\d+)$/.exec(raw)
  if (fraction) return `f/${fraction[1]}.${fraction[2]}`

  const single = /^f(\d+)$/.exec(raw)
  if (single) {
    const display = APERTURE_DISPLAY[single[1]]
    return display !== undefined ? `f/${display}` : undefined
  }

  return undefined
}

export function formatShutter(raw: string): string | undefined {
  const match = /^(\d+)-(\d+)s$/.exec(raw)
  if (match && match[1] === '1') return `${match[1]}/${match[2]}`
  return undefined
}

export function stripQuery(url: string): string {
  return url.split('?')[0]
}