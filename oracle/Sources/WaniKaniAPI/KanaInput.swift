// Port of ios/TKMKanaInput.m TKMConvertKanaText (Apache-2.0, David Sansome).
// Faithful to the Objective-C implementation: same UTF-16 indexing, same
// replacement search order, same trailing-lowercase trimming.
import Foundation

public func TKMConvertKanaText(_ text: String,
                               _ convertedAllCharacters: UnsafeMutablePointer<Bool>?) -> String {
  if let p = convertedAllCharacters {
    p.pointee = true
  }

  var ret: [UInt16] = Array(text.utf16)
  var i = 0
  while i < ret.count {
    if i > 0 {
      let current = ret[i]
      let last = ret[i - 1]
      let currentIsConsonant = Unicode.Scalar(current).map { kConsonants.contains($0) } ?? false
      let lastIsConsonant = Unicode.Scalar(last).map { kConsonants.contains($0) } ?? false
      if current != UInt16(UInt8(ascii: "n")), current == last,
         currentIsConsonant, lastIsConsonant {
        ret.replaceSubrange((i - 1) ... (i - 1), with: Array("っ".utf16))
        i += 1
        continue
      }
    }

    // Longest match first, exactly as the original.
    for len in stride(from: 4, through: 1, by: -1) {
      if len > i + 1 {
        continue
      }
      let range = (i - len + 1) ... i
      let slice = String(decoding: ret[range], as: UTF16.self)
      if let replacement = kReplacements[slice] {
        ret.replaceSubrange(range, with: Array(replacement.utf16))
        i -= len - 1
        break
      }
    }

    i += 1
  }

  // Replace n/m with ん.
  var index = 0
  while index < ret.count {
    if let scalar = Unicode.Scalar(ret[index]), kN.contains(scalar) {
      ret.replaceSubrange(index ... index, with: Array("ん".utf16))
    }
    index += 1
  }

  // Remove anything that isn't kana from the end.
  var tail = ret.count - 1
  while tail >= 0 {
    if let scalar = Unicode.Scalar(ret[tail]), CharacterSet.lowercaseLetters.contains(scalar) {
      ret.remove(at: tail)
      if let p = convertedAllCharacters {
        p.pointee = false
      }
      tail -= 1
    } else {
      break
    }
  }

  return String(decoding: ret, as: UTF16.self)
}
