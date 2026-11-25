// Port of ios/Extensions/NSString+LevenshteinDistance.m (Apache-2.0, David Sansome).
// Damerau-Levenshtein over UTF-16 code units, matching the original's indexing.
export function levenshteinDistance(self: string, other: string): number {
  if (self.length === 0) {
    return other.length
  }
  if (other.length === 0) {
    return self.length
  }

  const n = self.length + 1
  const m = other.length + 1
  const d = new Int32Array(n * m)

  for (let k = 0; k < n; k++) {
    d[k] = k
  }
  for (let k = 0; k < m; k++) {
    d[k * n] = k
  }

  for (let i = 1; i < n; i++) {
    for (let j = 1; j < m; j++) {
      const cost = self.charCodeAt(i - 1) === other.charCodeAt(j - 1) ? 0 : 1

      d[j * n + i] = Math.min(
        d[(j - 1) * n + i]! + 1,
        d[j * n + i - 1]! + 1,
        d[(j - 1) * n + i - 1]! + cost,
      )

      // Damerau transposition.
      if (
        i > 1 &&
        j > 1 &&
        self.charCodeAt(i - 1) === other.charCodeAt(j - 2) &&
        self.charCodeAt(i - 2) === other.charCodeAt(j - 1)
      ) {
        d[j * n + i] = Math.min(d[j * n + i]!, d[(j - 2) * n + i - 2]! + cost)
      }
    }
  }

  return d[n * m - 1]!
}
