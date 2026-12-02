import Foundation
import Capacitor
import AVFoundation
import Speech

/// Transcribes podcast audio with Apple's on-device speech recognizer.
///
/// The recognizer is built for short requests, so the episode is cut into 45-second windows that
/// overlap by 3 seconds. Each window keeps only the middle part of its transcript, so the kept ranges
/// tile the episode with no gaps or duplicates. Every finished window is sent to JavaScript as a
/// "speechWindow" event, which lets ad detection start before the whole episode is done.
///
/// Recognition is forced on-device. If the iPhone cannot do that for the language, the plugin
/// reports it and the JavaScript side falls back to the built-in Whisper model.
@objc(PodFlowSpeechPlugin)
public class PodFlowSpeechPlugin: CAPPlugin, CAPBridgedPlugin {
 public let identifier = "PodFlowSpeechPlugin"
 public let jsName = "PodFlowSpeech"
 public let pluginMethods: [CAPPluginMethod] = ["requestAccess","beginAudio","appendAudio","finishAudio","releaseAudio","transcribe","cancel"].map { CAPPluginMethod(name: $0, returnType: CAPPluginReturnPromise) }

 private struct Segment { let text: String; let start: Double; let end: Double }
 private enum WindowResult { case segments([Segment]); case failure(String); case cancelled }
 private final class Outcome {
  let lock = NSLock()
  var segments: [Segment] = []
  var error: NSError?
  var finished = false
 }

 private let windowSeconds = 45.0
 private let hopSeconds = 42.0
 private let trimSeconds = 1.5
 private let worker = DispatchQueue(label: "com.apadresfan.podflow.speech", qos: .utility)
 private let ioQueue = DispatchQueue(label: "com.apadresfan.podflow.speech.io")
 private let lock = NSLock()
 private var running = false
 private var cancelRequested = false
 private var activeTask: SFSpeechRecognitionTask?
 private var fileHandle: FileHandle?
 private var audioURL: URL?

 // MARK: Permission

 @objc func requestAccess(_ call: CAPPluginCall) {
  let localeID = call.getString("locale") ?? "en-US"
  SFSpeechRecognizer.requestAuthorization { status in
   DispatchQueue.main.async {
    let recognizer = SFSpeechRecognizer(locale: Locale(identifier: localeID))
    call.resolve([
     "authorized": status == .authorized,
     "status": PodFlowSpeechPlugin.describe(status),
     "available": recognizer?.isAvailable ?? false,
     "onDevice": recognizer?.supportsOnDeviceRecognition ?? false
    ])
   }
  }
 }

 private static func describe(_ status: SFSpeechRecognizerAuthorizationStatus) -> String {
  switch status {
  case .authorized: return "authorized"
  case .denied: return "denied"
  case .restricted: return "restricted"
  case .notDetermined: return "notDetermined"
  @unknown default: return "unknown"
  }
 }

 // MARK: Audio file transfer (the web layer holds the episode as a Blob)

 @objc func beginAudio(_ call: CAPPluginCall) {
  ioQueue.async {
   do {
    try self.fileHandle?.close()
    self.fileHandle = nil
    if let old = self.audioURL { try? FileManager.default.removeItem(at: old) }
    let ext = call.getString("ext") ?? "mp3"
    let safe = ["mp3","m4a","aac","wav","mp4","ogg"].contains(ext) ? ext : "mp3"
    let url = FileManager.default.temporaryDirectory.appendingPathComponent("podflow-speech-" + UUID().uuidString + "." + safe)
    FileManager.default.createFile(atPath: url.path, contents: nil)
    self.fileHandle = try FileHandle(forWritingTo: url)
    self.audioURL = url
    call.resolve()
   } catch {
    call.reject(error.localizedDescription)
   }
  }
 }

 @objc func appendAudio(_ call: CAPPluginCall) {
  ioQueue.async {
   do {
    guard let encoded = call.getString("data"), let data = Data(base64Encoded: encoded), let handle = self.fileHandle else {
     call.reject("Missing audio data")
     return
    }
    try handle.write(contentsOf: data)
    call.resolve()
   } catch {
    call.reject(error.localizedDescription)
   }
  }
 }

 @objc func finishAudio(_ call: CAPPluginCall) {
  ioQueue.async {
   do {
    try self.fileHandle?.close()
    self.fileHandle = nil
    call.resolve()
   } catch {
    call.reject(error.localizedDescription)
   }
  }
 }

 @objc func releaseAudio(_ call: CAPPluginCall) {
  ioQueue.async {
   try? self.fileHandle?.close()
   self.fileHandle = nil
   if let url = self.audioURL { try? FileManager.default.removeItem(at: url) }
   self.audioURL = nil
   call.resolve()
  }
 }

 // MARK: Transcription

 @objc func transcribe(_ call: CAPPluginCall) {
  lock.lock()
  let busy = running
  if !busy { running = true; cancelRequested = false }
  lock.unlock()
  if busy { call.reject("Speech recognition is already running"); return }

  guard let url = audioURL else { endRun(); call.reject("No audio loaded"); return }
  let localeID = call.getString("locale") ?? "en-US"
  guard let recognizer = SFSpeechRecognizer(locale: Locale(identifier: localeID)), recognizer.isAvailable else {
   endRun(); call.reject("Speech recognizer is unavailable"); return
  }
  guard recognizer.supportsOnDeviceRecognition else {
   endRun(); call.reject("On-device speech recognition is not available for this language on this iPhone"); return
  }
  let startAt = call.getDouble("startAt") ?? 0
  let coverage: [(Double, Double)] = (call.getArray("coverage", JSObject.self) ?? []).compactMap { item in
   guard let a = (item["start"] as? NSNumber)?.doubleValue, let b = (item["end"] as? NSNumber)?.doubleValue else { return nil }
   return (a, b)
  }
  worker.async { self.run(call, recognizer, url, startAt, coverage) }
 }

 @objc func cancel(_ call: CAPPluginCall) {
  lock.lock()
  cancelRequested = true
  let task = activeTask
  lock.unlock()
  task?.cancel()
  call.resolve()
 }

 private func endRun() {
  lock.lock()
  running = false
  activeTask = nil
  lock.unlock()
 }

 private func isCancelled() -> Bool {
  lock.lock()
  defer { lock.unlock() }
  return cancelRequested
 }

 private func run(_ call: CAPPluginCall, _ recognizer: SFSpeechRecognizer, _ url: URL, _ startAt: Double, _ coverage: [(Double, Double)]) {
  let file: AVAudioFile
  do {
   file = try AVAudioFile(forReading: url)
  } catch {
   endRun()
   call.reject("Could not read the audio file: " + error.localizedDescription)
   return
  }
  let rate = file.processingFormat.sampleRate
  guard rate > 0, file.length > 0 else {
   endRun()
   call.reject("The audio file is empty")
   return
  }
  let total = Double(file.length) / rate
  let count = max(1, Int(ceil(total / hopSeconds)))
  // Start at the window the listener is in, then wrap around to the beginning.
  let first = min(count - 1, max(0, Int(startAt / hopSeconds)))
  let order = Array(first..<count) + Array(0..<first)

  var finishedWindows = 0
  var failures = 0
  var consecutiveFailures = 0
  var lastError = ""

  for index in order {
   if isCancelled() { break }
   let keepStart = index == 0 ? 0 : Double(index) * hopSeconds + trimSeconds
   let keepEnd = index == count - 1 ? total + 30 : Double(index + 1) * hopSeconds + trimSeconds
   let alreadyDone = coverage.contains { $0.0 <= keepStart + 0.01 && $0.1 >= min(keepEnd, total) - 0.01 }
   if alreadyDone { finishedWindows += 1; continue }

   let start = Double(index) * hopSeconds
   let length = min(windowSeconds, total - start)
   if length < 0.5 { finishedWindows += 1; continue }

   switch recognizeWindow(recognizer, file, start, length) {
   case .cancelled:
    break
   case .failure(let message):
    failures += 1
    consecutiveFailures += 1
    lastError = message
   case .segments(let segments):
    consecutiveFailures = 0
    finishedWindows += 1
    let lines = buildLines(segments, offset: start).filter {
     let t = ($0["t"] as? Double) ?? 0
     return t >= keepStart && t < keepEnd
    }
    let payload: [String: Any] = [
     "start": start,
     "keepStart": keepStart,
     "keepEnd": keepEnd,
     "lines": lines,
     "done": finishedWindows,
     "total": count
    ]
    DispatchQueue.main.async { self.notifyListeners("speechWindow", data: payload) }
   }
   if consecutiveFailures >= 3 || (index == order.first && failures > 0) { break }
  }

  let wasCancelled = isCancelled()
  endRun()
  if wasCancelled {
   call.resolve(["cancelled": true, "failed": failures, "windows": count, "duration": total])
  } else if consecutiveFailures >= 3 {
   call.reject("Apple speech recognition kept failing: " + lastError)
  } else {
   call.resolve(["cancelled": false, "failed": failures, "windows": count, "duration": total])
  }
 }

 /// Recognizes one window of audio. Blocks the calling (background) queue until the result arrives.
 private func recognizeWindow(_ recognizer: SFSpeechRecognizer, _ file: AVAudioFile, _ start: Double, _ length: Double) -> WindowResult {
  let format = file.processingFormat
  let request = SFSpeechAudioBufferRecognitionRequest()
  request.requiresOnDeviceRecognition = true
  request.shouldReportPartialResults = false
  request.taskHint = .dictation
  if #available(iOS 16.0, *) { request.addsPunctuation = true }

  let outcome = Outcome()
  let signal = DispatchSemaphore(value: 0)
  let task = recognizer.recognitionTask(with: request) { result, error in
   outcome.lock.lock()
   if outcome.finished { outcome.lock.unlock(); return }
   if let result = result, result.isFinal {
    outcome.segments = result.bestTranscription.segments.map {
     Segment(text: $0.substring, start: $0.timestamp, end: $0.timestamp + $0.duration)
    }
    outcome.finished = true
   } else if let error = error {
    outcome.error = error as NSError
    outcome.finished = true
   }
   let done = outcome.finished
   outcome.lock.unlock()
   if done { signal.signal() }
  }
  lock.lock()
  activeTask = task
  let alreadyCancelled = cancelRequested
  lock.unlock()
  if alreadyCancelled { task.cancel() }

  file.framePosition = AVAudioFramePosition(start * format.sampleRate)
  var remaining = AVAudioFrameCount(length * format.sampleRate)
  let capacity: AVAudioFrameCount = 16384
  while remaining > 0 && !isCancelled() {
   let frames = min(capacity, remaining)
   guard let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: frames) else { break }
   do { try file.read(into: buffer, frameCount: frames) } catch { break }
   if buffer.frameLength == 0 { break }
   request.append(buffer)
   remaining -= min(remaining, buffer.frameLength)
  }
  request.endAudio()

  if signal.wait(timeout: .now() + 180) == .timedOut {
   task.cancel()
   return .failure("Speech recognition timed out")
  }
  lock.lock()
  activeTask = nil
  lock.unlock()
  if isCancelled() { return .cancelled }

  if let error = outcome.error {
   // A window of music or silence is not a failure.
   let text = error.localizedDescription.lowercased()
   if (error.domain == "kAFAssistantErrorDomain" && error.code == 1110) || text.contains("no speech") {
    return .segments([])
   }
   return .failure(error.localizedDescription)
  }
  return .segments(outcome.segments)
 }

 /// Groups recognized words into transcript lines of a few seconds each: break at sentence ends,
 /// at pauses, and never let a line run past 11 seconds.
 private func buildLines(_ segments: [Segment], offset: Double) -> [[String: Any]] {
  var lines: [[String: Any]] = []
  var words: [String] = []
  var lineStart = 0.0
  var lineEnd = 0.0
  func round2(_ x: Double) -> Double { (x * 100).rounded() / 100 }
  func flush() {
   guard !words.isEmpty else { return }
   lines.append(["t": round2(offset + lineStart), "end": round2(offset + lineEnd), "text": words.joined(separator: " ")])
   words.removeAll()
  }
  for segment in segments {
   let text = segment.text.trimmingCharacters(in: .whitespacesAndNewlines)
   if text.isEmpty { continue }
   if !words.isEmpty {
    let pause = segment.start - lineEnd
    let length = lineEnd - lineStart
    if length >= 11 || (pause > 0.7 && length >= 3) { flush() }
   }
   if words.isEmpty { lineStart = segment.start }
   words.append(text)
   lineEnd = max(segment.end, segment.start)
   if let last = text.last, ".?!".contains(last), lineEnd - lineStart >= 4 { flush() }
  }
  flush()
  return lines
 }
}
