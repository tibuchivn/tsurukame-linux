// Port of ios/Extensions/NSString+LevenshteinDistance.m (Apache-2.0, David Sansome).
// Damerau-Levenshtein over UTF-16 code units, returning Float like the original.
import Foundation

extension String {
  public func levenshteinDistance(to other: String) -> Float {
    let selfUnits = Array(utf16)
    let otherUnits = Array(other.utf16)
    if selfUnits.isEmpty {
      return Float(otherUnits.count)
    }
    if otherUnits.isEmpty {
      return Float(selfUnits.count)
    }

    let n = selfUnits.count + 1
    let m = otherUnits.count + 1
    var d = [Int](repeating: 0, count: n * m)

    for k in 0 ..< n {
      d[k] = k
    }
    for k in 0 ..< m {
      d[k * n] = k
    }

    for i in 1 ..< n {
      for j in 1 ..< m {
        let cost = selfUnits[i - 1] == otherUnits[j - 1] ? 0 : 1
        d[j * n + i] = Swift.min(d[(j - 1) * n + i] + 1,
                                 d[j * n + i - 1] + 1,
                                 d[(j - 1) * n + i - 1] + cost)

        // Damerau transposition.
        if i > 1, j > 1, selfUnits[i - 1] == otherUnits[j - 2],
           selfUnits[i - 2] == otherUnits[j - 1] {
          d[j * n + i] = min(d[j * n + i], d[(j - 2) * n + i - 2] + cost)
        }
      }
    }

    return Float(d[n * m - 1])
  }
}
