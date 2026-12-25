type Cell = string | number

function toCell(value: Cell): string {
  if (typeof value === 'number') return value.toLocaleString('fr-BE', { useGrouping: false, maximumFractionDigits: 3 })
  // Un texte saisi par un client ne doit pas devenir une formule dans Excel
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value
  return `"${safe.replaceAll('"', '""')}"`
}

// Point-virgule, virgule décimale et BOM : Excel en français ouvre le fichier directement
export const toCsv = (rows: Cell[][]) => `\ufeff${rows.map((row) => row.map(toCell).join(';')).join('\r\n')}`

export function downloadCsv(filename: string, rows: Cell[][]) {
  const url = URL.createObjectURL(new Blob([toCsv(rows)], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  URL.revokeObjectURL(url)
}
