// Parse the user "Enviar" field: hex bytes (space-separated pairs or a single
// continuous even-length hex string) or plain UTF-8 text.

export function parseInput(text: string): number[] {
  const trimmed = text.replace(/\r?\n$/, '')
  if (trimmed.length === 0) return []

  const tokens = trimmed.split(/\s+/)
  const isHexPairs = tokens.every((token) => /^[0-9a-fA-F]{2}$/.test(token))
  if (isHexPairs) {
    return tokens.map((token) => parseInt(token, 16))
  }

  if (/^[0-9a-fA-F]{2,}$/.test(trimmed) && trimmed.length % 2 === 0) {
    const bytes: number[] = []
    for (let i = 0; i < trimmed.length; i += 2) {
      bytes.push(parseInt(trimmed.slice(i, i + 2), 16))
    }
    return bytes
  }

  return Array.from(Buffer.from(text, 'utf8'))
}
