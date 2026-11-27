// swift-tools-version: 5.10
import PackageDescription

let package = Package(
    name: "audio-helper",
    platforms: [
        .macOS(.v13)
    ],
    targets: [
        .executableTarget(
            name: "audio-helper",
            path: "Sources"
        )
    ]
)
