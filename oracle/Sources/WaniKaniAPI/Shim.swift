// Shim of the subset of the real WaniKaniAPI protobuf module that
// AnswerChecker.swift touches. Field names and semantics mirror
// ios/WaniKaniAPI/Sources/WaniKaniAPI/Subject.swift and wanikani_api.pb.swift;
// only the surface used by the checker is modelled.
import Foundation

public enum TKMAlphabet {
  case hiragana
  case katakana
}

public struct TKMMeaning {
  public enum Kind {
    case blacklist
    case other
  }

  public var meaning: String
  public var type: Kind

  public init(meaning: String, type: Kind = .other) {
    self.meaning = meaning
    self.type = type
  }
}

public struct TKMReading {
  public var reading: String

  public init(reading: String) {
    self.reading = reading
  }
}

public struct TKMSubject {
  public var japanese: String
  public var componentSubjectIds: [Int64]
  public var hasKanji: Bool
  public var hasVocabulary: Bool
  public var primaryReadings: [TKMReading]
  public var alternateReadings: [TKMReading]
  public var meanings: [TKMMeaning]

  public init(japanese: String,
              componentSubjectIds: [Int64] = [],
              hasKanji: Bool = false,
              hasVocabulary: Bool = false,
              primaryReadings: [TKMReading] = [],
              alternateReadings: [TKMReading] = [],
              meanings: [TKMMeaning] = []) {
    self.japanese = japanese
    self.componentSubjectIds = componentSubjectIds
    self.hasKanji = hasKanji
    self.hasVocabulary = hasVocabulary
    self.primaryReadings = primaryReadings
    self.alternateReadings = alternateReadings
    self.meanings = meanings
  }
}

public struct TKMStudyMaterials {
  public var meaningSynonyms: [String]

  public init(meaningSynonyms: [String] = []) {
    self.meaningSynonyms = meaningSynonyms
  }
}

/// Shim of the protobuf message MarkupFormatter returns, so the verbatim
/// MarkupFormatter.swift compiles and runs unchanged.
public struct TKMFormattedText {
  public enum Format: Int {
    case unknown = 0
    case radical = 1
    case kanji = 2
    case japanese = 3
    case reading = 4
    case vocabulary = 5
    case italic = 6
    case bold = 7
    case link = 8
  }

  public var text: String = ""
  public var format: [Format] = []
  public var linkURL: String?

  public init() {}
}
