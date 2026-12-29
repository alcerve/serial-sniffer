// ============================================================================
// Parseo del campo "Enviar": admite bytes hex (pares separados por espacios o
// una cadena hex continua de longitud par) o texto plano en UTF-8.
// ============================================================================

export function parseInput(text: string): number[] {
  // Quita un posible salto de línea final.
  const trimmed = text.replace(/\r?\n$/, '')
  // Si no queda nada, no hay bytes que enviar.
  if (trimmed.length === 0) return []

  // Divide por espacios/tabuladores para detectar pares hex separados.
  const tokens = trimmed.split(/\s+/)
  // true si todos los tokens son pares hex de exactamente 2 dígitos.
  const isHexPairs = tokens.every((token) => /^[0-9a-fA-F]{2}$/.test(token))
  if (isHexPairs) {
    // Convierte cada par hex a su byte correspondiente.
    return tokens.map((token) => parseInt(token, 16))
  }

  // Caso hex continuo: solo dígitos hex y longitud par (p. ej. "0103000A").
  if (/^[0-9a-fA-F]{2,}$/.test(trimmed) && trimmed.length % 2 === 0) {
    const bytes: number[] = []
    // Lee de 2 en 2 caracteres y los interpreta en base 16.
    for (let i = 0; i < trimmed.length; i += 2) {
      bytes.push(parseInt(trimmed.slice(i, i + 2), 16))
    }
    return bytes
  }

  // En cualquier otro caso, se envía el texto tal cual como UTF-8.
  return Array.from(Buffer.from(text, 'utf8'))
}
