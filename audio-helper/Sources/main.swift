// FlowScribe Audio Helper
// Captures system audio via ScreenCaptureKit and writes 30-second WAV chunks.

import Foundation
import ScreenCaptureKit
import CoreMedia
import AVFoundation

// MARK: - Constants

let kSampleRate: Int = 16000
let kChannelCount: Int = 1
let kBitsPerSample: Int = 16
let kChunkDurationSeconds: Double = 30.0
let kOutputDir = "/tmp/flowscribe"

// MARK: - WAV Writer

func writeWAV(samples: [Int16], to url: URL) throws {
    let dataSize = UInt32(samples.count * MemoryLayout<Int16>.size)
    let fileSize = UInt32(36 + dataSize)

    var header = Data()

    // RIFF chunk
    header.append(contentsOf: [UInt8]("RIFF".utf8))
    header.append(contentsOf: withUnsafeBytes(of: fileSize.littleEndian) { Array($0) })
    header.append(contentsOf: [UInt8]("WAVE".utf8))

    // fmt subchunk
    header.append(contentsOf: [UInt8]("fmt ".utf8))
    header.append(contentsOf: withUnsafeBytes(of: UInt32(16).littleEndian) { Array($0) })  // subchunk size
    header.append(contentsOf: withUnsafeBytes(of: UInt16(1).littleEndian) { Array($0) })   // PCM format
    header.append(contentsOf: withUnsafeBytes(of: UInt16(kChannelCount).littleEndian) { Array($0) })
    header.append(contentsOf: withUnsafeBytes(of: UInt32(kSampleRate).littleEndian) { Array($0) })
    let byteRate = UInt32(kSampleRate * kChannelCount * kBitsPerSample / 8)
    header.append(contentsOf: withUnsafeBytes(of: byteRate.littleEndian) { Array($0) })
    let blockAlign = UInt16(kChannelCount * kBitsPerSample / 8)
    header.append(contentsOf: withUnsafeBytes(of: blockAlign.littleEndian) { Array($0) })
    header.append(contentsOf: withUnsafeBytes(of: UInt16(kBitsPerSample).littleEndian) { Array($0) })

    // data subchunk
    header.append(contentsOf: [UInt8]("data".utf8))
    header.append(contentsOf: withUnsafeBytes(of: dataSize.littleEndian) { Array($0) })

    // Write file
    var fileData = header
    samples.withUnsafeBufferPointer { ptr in
        fileData.append(UnsafeBufferPointer(start: UnsafeRawPointer(ptr.baseAddress!)
            .assumingMemoryBound(to: UInt8.self), count: Int(dataSize)))
    }
    try fileData.write(to: url)
}

// MARK: - Audio Capture Delegate

class AudioCaptureDelegate: NSObject, SCStreamOutput, SCStreamDelegate {
    private let lock = NSLock()
    private var buffer: [Int16] = []
    private var chunkIndex: Int = 0
    private var timer: DispatchSourceTimer?
    private var stream: SCStream?
    private let outputDir: URL

    override init() {
        self.outputDir = URL(fileURLWithPath: kOutputDir)
        super.init()
    }

    func setStream(_ stream: SCStream) {
        self.stream = stream
    }

    // SCStreamOutput: called when audio samples arrive
    func stream(_ stream: SCStream, didOutputSampleBuffer sampleBuffer: CMSampleBuffer,
                of outputType: SCStreamOutputType) {
        guard outputType == .audio else { return }
        guard CMSampleBufferDataIsReady(sampleBuffer) else { return }

        guard let blockBuffer = CMSampleBufferGetDataBuffer(sampleBuffer) else { return }

        let length = CMBlockBufferGetDataLength(blockBuffer)
        var rawData = Data(count: length)
        rawData.withUnsafeMutableBytes { rawPtr in
            guard let baseAddr = rawPtr.baseAddress else { return }
            CMBlockBufferCopyDataBytes(blockBuffer, atOffset: 0, dataLength: length, destination: baseAddr)
        }

        // The stream is configured for 16kHz mono Int16, but ScreenCaptureKit
        // delivers Float32 samples regardless of configuration.
        // Detect format from the sample buffer's format description.
        let formatDesc = CMSampleBufferGetFormatDescription(sampleBuffer)
        let asbd = formatDesc.flatMap { CMAudioFormatDescriptionGetStreamBasicDescription($0)?.pointee }

        var int16Samples: [Int16] = []

        if let asbd = asbd,
           asbd.mFormatFlags & kAudioFormatFlagIsFloat != 0 {
            // Float32 input -- convert to Int16
            let floatCount = length / MemoryLayout<Float32>.size
            rawData.withUnsafeBytes { rawPtr in
                let floatPtr = rawPtr.bindMemory(to: Float32.self)
                int16Samples.reserveCapacity(floatCount)
                for i in 0..<floatCount {
                    let clamped = max(-1.0, min(1.0, floatPtr[i]))
                    int16Samples.append(Int16(clamped * Float32(Int16.max)))
                }
            }

            // If source is stereo (or more), downmix to mono
            let sourceChannels = Int(asbd.mChannelsPerFrame)
            if sourceChannels > 1 {
                var mono: [Int16] = []
                mono.reserveCapacity(int16Samples.count / sourceChannels)
                for i in stride(from: 0, to: int16Samples.count - sourceChannels + 1, by: sourceChannels) {
                    var sum: Int32 = 0
                    for ch in 0..<sourceChannels {
                        sum += Int32(int16Samples[i + ch])
                    }
                    mono.append(Int16(clamping: sum / Int32(sourceChannels)))
                }
                int16Samples = mono
            }

            // If source sample rate differs from 16kHz, resample naively
            let sourceSR = Int(asbd.mSampleRate)
            if sourceSR != kSampleRate && sourceSR > 0 {
                var resampled: [Int16] = []
                let ratio = Double(sourceSR) / Double(kSampleRate)
                let outCount = Int(Double(int16Samples.count) / ratio)
                resampled.reserveCapacity(outCount)
                for i in 0..<outCount {
                    let srcIdx = min(Int(Double(i) * ratio), int16Samples.count - 1)
                    resampled.append(int16Samples[srcIdx])
                }
                int16Samples = resampled
            }
        } else {
            // Already Int16 PCM
            let sampleCount = length / MemoryLayout<Int16>.size
            rawData.withUnsafeBytes { rawPtr in
                let ptr = rawPtr.bindMemory(to: Int16.self)
                int16Samples = Array(UnsafeBufferPointer(start: ptr.baseAddress, count: sampleCount))
            }
        }

        lock.lock()
        buffer.append(contentsOf: int16Samples)
        lock.unlock()
    }

    // SCStreamDelegate: handle errors
    func stream(_ stream: SCStream, didStopWithError error: Error) {
        fputs("audio-helper: stream stopped with error: \(error.localizedDescription)\n", stderr)
        flushAndExit()
    }

    // Start the 30-second chunk timer
    func startChunkTimer() {
        let source = DispatchSource.makeTimerSource(queue: DispatchQueue.global(qos: .userInitiated))
        source.schedule(deadline: .now() + kChunkDurationSeconds,
                        repeating: kChunkDurationSeconds)
        source.setEventHandler { [weak self] in
            self?.writeChunk()
        }
        source.resume()
        self.timer = source
    }

    // Write current buffer as a WAV chunk
    func writeChunk() {
        lock.lock()
        let samples = buffer
        buffer.removeAll(keepingCapacity: true)
        lock.unlock()

        guard !samples.isEmpty else { return }

        let filename = String(format: "chunk_%03d.wav", chunkIndex)
        let fileURL = outputDir.appendingPathComponent(filename)
        chunkIndex += 1

        do {
            try writeWAV(samples: samples, to: fileURL)
            // Print path to stdout so Electron can detect it
            print(fileURL.path)
            fflush(stdout)
        } catch {
            fputs("audio-helper: failed to write \(filename): \(error.localizedDescription)\n", stderr)
        }
    }

    // Flush remaining audio and exit
    func flushAndExit() {
        timer?.cancel()
        timer = nil

        if let s = stream {
            let sem = DispatchSemaphore(value: 0)
            s.stopCapture { _ in sem.signal() }
            _ = sem.wait(timeout: .now() + 2)
        }

        writeChunk()
        exit(0)
    }
}

// MARK: - Permission Check

func checkPermission() {
    let sem = DispatchSemaphore(value: 0)
    var granted = false

    if #available(macOS 14.0, *) {
        SCShareableContent.getExcludingDesktopWindows(false, onScreenWindowsOnly: false) { content, error in
            granted = (content != nil && error == nil)
            sem.signal()
        }
    } else {
        SCShareableContent.getExcludingDesktopWindows(false, onScreenWindowsOnly: false) { content, error in
            granted = (content != nil && error == nil)
            sem.signal()
        }
    }

    _ = sem.wait(timeout: .now() + 10)
    exit(granted ? 0 : 1)
}

// MARK: - Main Entry Point

if CommandLine.arguments.contains("--check-permission") {
    checkPermission()
    // checkPermission calls exit() itself; this is a fallback
    exit(1)
}

// Create output directory
do {
    try FileManager.default.createDirectory(atPath: kOutputDir, withIntermediateDirectories: true)
} catch {
    fputs("audio-helper: failed to create \(kOutputDir): \(error.localizedDescription)\n", stderr)
    exit(1)
}

// Set up signal handling for clean shutdown
let delegate = AudioCaptureDelegate()

signal(SIGTERM) { _ in
    // Cannot capture delegate directly in a C signal handler.
    // We use DispatchSource instead below.
    // This is a no-op placeholder.
}

let sigTermSource = DispatchSource.makeSignalSource(signal: SIGTERM, queue: .main)
sigTermSource.setEventHandler { delegate.flushAndExit() }
sigTermSource.resume()
signal(SIGTERM, SIG_IGN)  // Let DispatchSource handle it

let sigIntSource = DispatchSource.makeSignalSource(signal: SIGINT, queue: .main)
sigIntSource.setEventHandler { delegate.flushAndExit() }
sigIntSource.resume()
signal(SIGINT, SIG_IGN)  // Let DispatchSource handle it

// Enumerate shareable content and start capture
let semStart = DispatchSemaphore(value: 0)

SCShareableContent.getExcludingDesktopWindows(false, onScreenWindowsOnly: false) { content, error in
    guard let content = content else {
        fputs("audio-helper: screen capture permission denied or error: \(error?.localizedDescription ?? "unknown")\n", stderr)
        exit(1)
    }

    // Use a display-based filter to capture all system audio.
    // We need at least one display to create the filter.
    guard let display = content.displays.first else {
        fputs("audio-helper: no displays found\n", stderr)
        exit(1)
    }

    let filter = SCContentFilter(display: display, excludingApplications: [], exceptingWindows: [])

    let config = SCStreamConfiguration()
    config.capturesAudio = true
    config.excludesCurrentProcessAudio = false
    config.sampleRate = kSampleRate
    config.channelCount = kChannelCount
    // We don't need video; minimize overhead
    config.width = 2
    config.height = 2
    config.minimumFrameInterval = CMTime(value: 1, timescale: 1)  // 1 fps minimum video

    let stream = SCStream(filter: filter, configuration: config, delegate: delegate)
    delegate.setStream(stream)

    do {
        try stream.addStreamOutput(delegate, type: .audio, sampleHandlerQueue: DispatchQueue(
            label: "com.flowscribe.audio", qos: .userInitiated))
    } catch {
        fputs("audio-helper: failed to add stream output: \(error.localizedDescription)\n", stderr)
        exit(1)
    }

    stream.startCapture { error in
        if let error = error {
            fputs("audio-helper: failed to start capture: \(error.localizedDescription)\n", stderr)
            exit(1)
        }
        delegate.startChunkTimer()
        fputs("audio-helper: capturing system audio\n", stderr)
        semStart.signal()
    }
}

_ = semStart.wait(timeout: .now() + 15)

// Keep the process alive on the main run loop
RunLoop.main.run()
