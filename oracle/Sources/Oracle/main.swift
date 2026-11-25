// Golden-master oracle runner: reads JSONL cases on stdin, runs the verbatim
// app AnswerChecker, and prints one JSONL result per case on stdout.
import Foundation
import WaniKaniAPI

struct MeaningJSON: Codable {
  var meaning: String
  var type: String?
}

struct SubjectJSON: Codable {
  var japanese: String
  var componentSubjectIds: [Int64]?
  var hasKanji: Bool?
  var hasVocabulary: Bool?
  var primaryReadings: [String]?
  var alternateReadings: [String]?
  var meanings: [MeaningJSON]?
}

struct StudyMaterialsJSON: Codable {
  var meaningSynonyms: [String]?
}

struct ComponentJSON: Codable {
  var id: Int64
  var subject: SubjectJSON
}

struct CaseJSON: Codable {
  var id: String?
  var mode: String?
  var taskType: String
  var answer: String
  var subject: SubjectJSON
  var studyMaterials: StudyMaterialsJSON?
  var components: [ComponentJSON]?
}

struct RangesJSON: Codable {
  var location: Int
  var length: Int
}

struct ResultJSON: Codable {
  var id: String?
  var result: String
  var ranges: [RangesJSON]
  var value: String?
  var error: String?
}

func toSubject(_ j: SubjectJSON) -> TKMSubject {
  TKMSubject(
    japanese: j.japanese,
    componentSubjectIds: j.componentSubjectIds ?? [],
    hasKanji: j.hasKanji ?? false,
    hasVocabulary: j.hasVocabulary ?? false,
    primaryReadings: (j.primaryReadings ?? []).map { TKMReading(reading: $0) },
    alternateReadings: (j.alternateReadings ?? []).map { TKMReading(reading: $0) },
    meanings: (j.meanings ?? []).map {
      TKMMeaning(meaning: $0.meaning, type: ($0.type == "blacklist") ? .blacklist : .other)
    }
  )
}

func formatName(_ format: TKMFormattedText.Format) -> String {
  switch format {
  case .unknown: return "unknown"
  case .radical: return "radical"
  case .kanji: return "kanji"
  case .japanese: return "japanese"
  case .reading: return "reading"
  case .vocabulary: return "vocabulary"
  case .italic: return "italic"
  case .bold: return "bold"
  case .link: return "link"
  }
}

func describe(_ r: AnswerChecker.AnswerCheckerResult) -> (String, [RangesJSON]) {
  switch r {
  case .Precise:
    return ("precise", [])
  case .Imprecise:
    return ("imprecise", [])
  case .OtherKanjiReading:
    return ("other_kanji_reading", [])
  case .MismatchingOkurigana(let ranges):
    return ("mismatching_okurigana", ranges.map { RangesJSON(location: $0.location, length: $0.length) })
  case .ContainsInvalidCharacters(let ranges):
    return ("contains_invalid_characters",
            ranges.map { RangesJSON(location: $0.location, length: $0.length) })
  case .IsReadingButWantMeaning:
    return ("is_reading_but_want_meaning", [])
  case .Incorrect:
    return ("incorrect", [])
  }
}

let encoder = JSONEncoder()
encoder.outputFormatting = []

while let line = readLine(strippingNewline: true) {
  if line.trimmingCharacters(in: .whitespaces).isEmpty {
    continue
  }

  var id: String?
  do {
    let parsed = try JSONDecoder().decode(CaseJSON.self, from: Data(line.utf8))
    id = parsed.id

    // Pure-string modes: used to pin normalizedString / convertKatakanaToHiragana,
    // whose behaviour depends on ICU StringTransform.
    if let mode = parsed.mode {
      let taskType: TaskType = parsed.taskType == "reading" ? .reading : .meaning
      switch mode {
      case "normalize":
        let value = AnswerChecker.normalizedString(parsed.answer, taskType: taskType)
        print(String(decoding: try encoder.encode(ResultJSON(id: id, result: "ok", ranges: [],
                                                             value: value, error: nil)), as: UTF8.self))
        continue
      case "katakana_to_hiragana":
        let value = AnswerChecker.convertKatakanaToHiragana(parsed.answer)
        print(String(decoding: try encoder.encode(ResultJSON(id: id, result: "ok", ranges: [],
                                                             value: value, error: nil)), as: UTF8.self))
        continue
      case "markup":
        // Runs the verbatim MarkupFormatter over the input and serialises the segments.
        let segments = parseFormattedText(parsed.answer).map { segment -> [String: Any] in
          var entry: [String: Any] = [
            "text": segment.text,
            "formats": segment.format.map { formatName($0) },
          ]
          if let url = segment.linkURL {
            entry["linkUrl"] = url
          }
          return entry
        }
        let data = try JSONSerialization.data(withJSONObject: segments, options: [.sortedKeys])
        print(String(decoding: try encoder.encode(ResultJSON(id: id, result: "ok", ranges: [],
                                                             value: String(decoding: data, as: UTF8.self),
                                                             error: nil)), as: UTF8.self))
        continue
      default:
        break
      }
    }

    let cache = LocalCachingClient()
    for component in parsed.components ?? [] {
      cache.store(toSubject(component.subject), id: component.id)
    }

    let taskType: TaskType = parsed.taskType == "reading" ? .reading : .meaning
    let studyMaterials = parsed.studyMaterials.map {
      TKMStudyMaterials(meaningSynonyms: $0.meaningSynonyms ?? [])
    }

    let rawAnswer = taskType == .reading
      ? AnswerChecker.normalizedString(parsed.answer, taskType: .reading)
      : AnswerChecker.normalizedString(parsed.answer, taskType: .meaning)

    let result = AnswerChecker.checkAnswer(
      rawAnswer,
      subject: toSubject(parsed.subject),
      studyMaterials: studyMaterials,
      taskType: taskType,
      localCachingClient: cache
    )

    let (name, ranges) = describe(result)
    let out = ResultJSON(id: id, result: name, ranges: ranges, error: nil)
    print(String(decoding: try encoder.encode(out), as: UTF8.self))
  } catch {
    let out = ResultJSON(id: id, result: "error", ranges: [], error: "\(error)")
    print(String(decoding: (try? encoder.encode(out)) ?? Data(), as: UTF8.self))
  }
}
