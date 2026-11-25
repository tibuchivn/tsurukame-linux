// Minimal stand-in for the app's LocalCachingClient: the checker only needs
// `getSubject(id:)` (used for the single-kanji vocabulary reading fallback).
import Foundation
import WaniKaniAPI

final class LocalCachingClient {
  private var subjects: [Int64: TKMSubject] = [:]

  func store(_ subject: TKMSubject, id: Int64) {
    subjects[id] = subject
  }

  func getSubject(id: Int64) -> TKMSubject? {
    subjects[id]
  }
}
