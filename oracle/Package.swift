// swift-tools-version:5.9
import PackageDescription

let package = Package(
  name: "Oracle",
  targets: [
    // Named WaniKaniAPI so the verbatim-copied app sources compile unchanged.
    .target(name: "WaniKaniAPI"),
    .executableTarget(name: "Oracle", dependencies: ["WaniKaniAPI"]),
  ]
)
