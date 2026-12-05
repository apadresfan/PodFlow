import Foundation
import Capacitor
import AVFoundation
import MediaPlayer
import AudioToolbox
import Speech

// Voice Boost: a shared gain cell the audio tap reads on the render thread.
private final class BoostBox {
 var gain: Float = 1
 var isFloat = false
 var bitsPerChannel: UInt32 = 0
}
// One box for the whole app: the tap callbacks read it directly, so no tap
// storage or client-info retrieval is needed on the render thread.
private let sharedBoostBox = BoostBox()
private func pfTapInit(tap: MTAudioProcessingTap, clientInfo: UnsafeMutableRawPointer?, storageOut: UnsafeMutablePointer<UnsafeMutableRawPointer?>) {}
private func pfTapFinalize(tap: MTAudioProcessingTap) {}
private func pfTapPrepare(tap: MTAudioProcessingTap, maxFrames: CMItemCount, processingFormat: UnsafePointer<AudioStreamBasicDescription>) {
 // The processing format arrives here (there is no formatChange callback in
 // this API): remember whether samples are 32-bit float so the process
 // callback can safely scale them.
 let box = sharedBoostBox
 box.isFloat = (processingFormat.pointee.mFormatFlags & kAudioFormatFlagIsFloat) != 0
 box.bitsPerChannel = processingFormat.pointee.mBitsPerChannel
}
private func pfTapUnprepare(tap: MTAudioProcessingTap) {}
private func pfTapProcess(tap: MTAudioProcessingTap, numberFrames: CMItemCount, flags: MTAudioProcessingTapFlags, bufferListInOut: UnsafeMutablePointer<AudioBufferList>, numberFramesOut: UnsafeMutablePointer<CMItemCount>, flagsOut: UnsafeMutablePointer<MTAudioProcessingTapFlags>) {
 var frameCount = numberFrames
 let status = MTAudioProcessingTapGetSourceAudio(tap, numberFrames, bufferListInOut, flagsOut, nil, &frameCount)
 numberFramesOut.pointee = frameCount
 guard status == noErr else { return }
 let box = sharedBoostBox
 let g = box.gain
 if g == 1 || !box.isFloat || box.bitsPerChannel != 32 { return }
 for buffer in UnsafeMutableAudioBufferListPointer(bufferListInOut) {
  guard let data = buffer.mData else { continue }
  let count = Int(buffer.mDataByteSize) / MemoryLayout<Float>.size
  let samples = data.bindMemory(to: Float.self, capacity: count)
  for i in 0..<count {
   var y = samples[i] * g
   if y > 0.95 { y = 0.95 + 0.05 * tanhf((y - 0.95) / 0.05) }
   else if y < -0.95 { y = -0.95 - 0.05 * tanhf((-y - 0.95) / 0.05) }
   samples[i] = y
  }
 }
}

@objc(PodFlowAudioPlugin)
public class PodFlowAudioPlugin: CAPPlugin, CAPBridgedPlugin {
 public let identifier = "PodFlowAudioPlugin"
 public let jsName = "PodFlowAudio"
 public let pluginMethods: [CAPPluginMethod] = ["loadAudio","playAudio","pauseAudio","seekAudio","setRate","state","beginFile","appendFile","finishFile","setMetadata","setSkips","setBoost","speechAvailable","transcribeFile","beginSpeechFile","appendSpeechFile","finishSpeechFile","deleteSpeechFile"].map { CAPPluginMethod(name: $0, returnType: CAPPluginReturnPromise) }
 private let player = AVPlayer()
 private var rate: Float = 1
 private var generation = 0
 private var observer: Any?
 private var itemObservation: NSKeyValueObservation?
 private var endObserver: NSObjectProtocol?
 private var interruptions: NSObjectProtocol?
 private var routes: NSObjectProtocol?
 private var resumeAfterInterruption = false
 private var titleText = "", artistText = ""
 private var fileHandle: FileHandle?
 private var tempFile: URL?
 private var speechHandle: FileHandle?
 private var speechFile: URL?
 private var activeFile: URL?
 private var skips: [(Double,Double,String)] = []
 private var back: Double = 15, forward: Double = 30
 private var wanted = false
 private var seeking = false
 private var skipEvents: [[String:Any]] = []
 private var boostDb: Double = 0
 private let boostBox: BoostBox = sharedBoostBox
 private var boostTap: MTAudioProcessingTap?
 private var commercialHistory: [[String:Any]] = []
 private var commercialSequence = 0
 private func logCommercial(_ status: String, _ range: (Double,Double,String), _ from: Double, _ landed: Double? = nil) {
  commercialSequence += 1
  var event: [String:Any] = ["sequence":commercialSequence,"status":status,"start":range.0,"end":range.1,"from":from]
  if let landed=landed {event["landed"]=landed}
  commercialHistory.append(event)
  if commercialHistory.count>32 {commercialHistory.removeFirst()}
 }
 private func main(_ f: @escaping () -> Void) { DispatchQueue.main.async(execute: f) }
 private func ensureBoostTap() -> MTAudioProcessingTap? {
  if let t = boostTap { return t }
  var callbacks = MTAudioProcessingTapCallbacks(version: kMTAudioProcessingTapCallbacksVersion_0, clientInfo: Unmanaged.passUnretained(boostBox).toOpaque(), init: pfTapInit, finalize: pfTapFinalize, prepare: pfTapPrepare, unprepare: pfTapUnprepare, process: pfTapProcess)
  var tap: MTAudioProcessingTap?
  if MTAudioProcessingTapCreate(kCFAllocatorDefault, &callbacks, kMTAudioProcessingTapCreationFlag_PostEffects, &tap) == noErr { boostTap = tap }
  return boostTap
 }
 private func applyBoostMix() {
  guard let item = player.currentItem else { return }
  if abs(boostDb) < 0.5 { if item.audioMix != nil { item.audioMix = nil }; return }
  if item.audioMix != nil { return }
  guard let tap = ensureBoostTap(), let track = item.tracks.first(where: { $0.assetTrack?.mediaType == .audio })?.assetTrack else { return }
  let params = AVMutableAudioMixInputParameters(track: track)
  params.audioTapProcessor = tap
  let mix = AVMutableAudioMix()
  mix.inputParameters = [params]
  item.audioMix = mix
 }
 private func time() -> Double { let t=player.currentTime().seconds; return t.isFinite ? max(0,t) : 0 }
 private func duration() -> Double { let t=player.currentItem?.duration.seconds ?? 0; return t.isFinite ? max(0,t) : 0 }
 private func snapshot() -> [String:Any] { ["generation":generation,"position":time(),"duration":duration(),"paused": !wanted,"seeking":seeking,"ready":player.currentItem?.status == .readyToPlay,"error":player.currentItem?.error?.localizedDescription ?? "","skipEvents":skipEvents,"commercialHistory":commercialHistory] }
 private func emit(_ event: String = "timeupdate") { var s=snapshot(); s["event"]=event; notifyListeners("audioState",data:s); skipEvents.removeAll() }
 private func updateNowPlaying() { MPNowPlayingInfoCenter.default().nowPlayingInfo=[MPMediaItemPropertyTitle:titleText,MPMediaItemPropertyArtist:artistText,MPMediaItemPropertyPlaybackDuration:duration(),MPNowPlayingInfoPropertyElapsedPlaybackTime:time(),MPNowPlayingInfoPropertyPlaybackRate:wanted ? player.rate : 0,MPNowPlayingInfoPropertyDefaultPlaybackRate:rate] }
 private func start() { do { try AVAudioSession.sharedInstance().setCategory(.playback,mode:.spokenAudio); try AVAudioSession.sharedInstance().setActive(true); wanted=true; player.playImmediately(atRate:rate); updateNowPlaying(); emit("play") } catch { wanted=false; emit("error") } }
 private func stop() { wanted=false; player.pause(); updateNowPlaying(); emit("pause") }
 private func seek(_ t: Double, completion: ((Bool,Double)->Void)? = nil) { guard t.isFinite, player.currentItem != nil else {return}; seeking=true; let g=generation; player.seek(to:CMTime(seconds:max(0,min(t,duration()>0 ? duration():t)),preferredTimescale:600),toleranceBefore:.zero,toleranceAfter:.zero) { [weak self] finished in DispatchQueue.main.async { guard let self=self,self.generation==g else{return};completion?(finished,self.time());self.seeking=false;self.updateNowPlaying();self.emit("timeupdate") } } }
 public override func load() {
  observer=player.addPeriodicTimeObserver(forInterval:CMTime(seconds:0.25,preferredTimescale:600),queue:.main){[weak self] _ in guard let self=self else{return}; if self.wanted && !self.seeking,let r=self.skips.first(where:{self.time() >= $0.0 && self.time() < $0.1-0.2}) {let t=self.time();self.skipEvents.append(["kind":r.2,"start":r.0,"end":r.1,"seconds":r.1-t]);if r.2=="ad" {self.logCommercial("requested",r,t)}
   self.seek(r.1) { finished,actual in
    if r.2=="ad" {self.logCommercial(finished ? (abs(actual-r.1)<=1 ? "landed":"different landing"):"interrupted",r,t,actual)}
   }
  };self.emit()}
  endObserver=NotificationCenter.default.addObserver(forName:.AVPlayerItemDidPlayToEndTime,object:nil,queue:.main){[weak self] n in guard let self=self,let item=n.object as? AVPlayerItem,item === self.player.currentItem else{return};self.wanted=false;self.updateNowPlaying();self.emit("ended")}
  interruptions=NotificationCenter.default.addObserver(forName:AVAudioSession.interruptionNotification,object:nil,queue:.main){[weak self] n in guard let self=self,let raw=n.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt,let type=AVAudioSession.InterruptionType(rawValue:raw) else{return};if type == .began {self.resumeAfterInterruption=self.wanted;self.stop()}else{let opt=AVAudioSession.InterruptionOptions(rawValue:n.userInfo?[AVAudioSessionInterruptionOptionKey] as? UInt ?? 0);if self.resumeAfterInterruption && opt.contains(.shouldResume){self.start()};self.resumeAfterInterruption=false}}
  routes=NotificationCenter.default.addObserver(forName:AVAudioSession.routeChangeNotification,object:nil,queue:.main){[weak self] n in if (n.userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt)==AVAudioSession.RouteChangeReason.oldDeviceUnavailable.rawValue {self?.stop()}}
  let c=MPRemoteCommandCenter.shared()
  c.playCommand.addTarget{[weak self] _ in self?.main{self?.start()};return .success}
  c.pauseCommand.addTarget{[weak self] _ in self?.main{self?.stop()};return .success}
  c.togglePlayPauseCommand.addTarget{[weak self] _ in self?.main{guard let s=self else{return};if s.wanted{s.stop()}else{s.start()}};return .success}
  c.skipForwardCommand.preferredIntervals=[30];c.skipBackwardCommand.preferredIntervals=[15]
  c.skipForwardCommand.addTarget{[weak self] _ in self?.main{guard let s=self else{return};s.seek(s.time()+s.forward)};return .success}
  c.skipBackwardCommand.addTarget{[weak self] _ in self?.main{guard let s=self else{return};s.seek(s.time()-s.back)};return .success}
  c.changePlaybackPositionCommand.addTarget{[weak self] e in guard let e=e as? MPChangePlaybackPositionCommandEvent else{return .commandFailed};self?.main{self?.seek(e.positionTime)};return .success}
 }
 @objc func loadAudio(_ call: CAPPluginCall) { main { [weak self] in guard let self = self else { call.reject("Audio engine unavailable"); return }; guard let raw=call.getString("url"),let u=URL(string:raw),["https","http","file"].contains(u.scheme ?? "") else{call.reject("Invalid audio URL");return};if u.isFileURL && u != self.tempFile {call.reject("Invalid local audio file");return};self.wanted=false;self.seeking=false;self.player.pause();self.itemObservation=nil;self.player.replaceCurrentItem(with:nil);if let old=self.activeFile,old != u {try? FileManager.default.removeItem(at:old)};self.activeFile=u.isFileURL ? u:nil;self.generation=call.getInt("generation") ?? 0;self.skips=[];self.skipEvents=[];self.commercialHistory=[];let item=AVPlayerItem(url:u);item.audioTimePitchAlgorithm = .timeDomain;self.player.replaceCurrentItem(with:item);self.applyBoostMix();let g=self.generation;self.itemObservation=item.observe(\.status,options:[.initial,.new]){[weak self] item,_ in DispatchQueue.main.async{[weak self] in guard let self=self,self.generation==g else{return};if item.status == .readyToPlay {self.applyBoostMix();self.updateNowPlaying();self.emit("loadedmetadata")}else if item.status == .failed {self.wanted=false;self.emit("error")}}};call.resolve() } }
 @objc func playAudio(_ call: CAPPluginCall){main{self.start();call.resolve()}}
 @objc func pauseAudio(_ call: CAPPluginCall){main{self.stop();call.resolve()}}
 @objc func seekAudio(_ call: CAPPluginCall){main{self.seek(call.getDouble("position") ?? 0);call.resolve()}}
 @objc func setRate(_ call: CAPPluginCall){main{self.rate=Float(max(0.5,min(3,call.getDouble("rate") ?? 1)));if self.wanted{self.player.rate=self.rate};self.updateNowPlaying();call.resolve()}}
 @objc func setBoost(_ call: CAPPluginCall){main{let db=max(-12,min(12,call.getDouble("db") ?? 0));self.boostDb=db;self.boostBox.gain=Float(pow(10,db/20));self.applyBoostMix();call.resolve()}}
 @objc func state(_ call: CAPPluginCall){main{call.resolve(self.snapshot())}}
 @objc func setMetadata(_ call: CAPPluginCall){main{self.titleText=call.getString("title") ?? "PodFlow";self.artistText=call.getString("artist") ?? "";self.back=call.getDouble("back") ?? 15;self.forward=call.getDouble("forward") ?? 30;MPRemoteCommandCenter.shared().skipBackwardCommand.preferredIntervals=[NSNumber(value:self.back)];MPRemoteCommandCenter.shared().skipForwardCommand.preferredIntervals=[NSNumber(value:self.forward)];self.updateNowPlaying();call.resolve()}}
 @objc func setSkips(_ call: CAPPluginCall){main{self.skips=(call.getArray("ranges",JSObject.self) ?? []).compactMap{r in guard let a=r["start"] as? Double,let b=r["end"] as? Double,a.isFinite,b.isFinite,b>a else{return nil};return(a,b,r["kind"] as? String ?? "ad")};call.resolve()}}

 // Apple Speech (iOS 26+): the system's SpeechAnalyzer transcribes a
 // downloaded episode file in a system process — far faster than the
 // bundled Whisper engine, and its model never counts against the app's
 // memory. The speech file slot is separate from the playback temp file
 // so the two never disturb each other.
 @objc func beginSpeechFile(_ call: CAPPluginCall){main{do{try self.speechHandle?.close();if let old=self.speechFile{try? FileManager.default.removeItem(at:old)};let ext=call.getString("ext") ?? "mp3";let safe=["mp3","m4a","aac","wav","mp4","ogg"].contains(ext) ? ext:"mp3";let u=FileManager.default.temporaryDirectory.appendingPathComponent("podflow-speech-"+UUID().uuidString+"."+safe);FileManager.default.createFile(atPath:u.path,contents:nil);self.speechFile=u;self.speechHandle=try FileHandle(forWritingTo:u);call.resolve()}catch{call.reject(error.localizedDescription)}}}
 @objc func appendSpeechFile(_ call: CAPPluginCall){main{do{guard let s=call.getString("data"),let d=Data(base64Encoded:s),let f=self.speechHandle else{call.reject("Missing file data");return};try f.write(contentsOf:d);call.resolve()}catch{call.reject(error.localizedDescription)}}}
 @objc func finishSpeechFile(_ call: CAPPluginCall){main{do{try self.speechHandle?.close();self.speechHandle=nil;guard let u=self.speechFile else{call.reject("Missing file");return};call.resolve(["url":u.absoluteString])}catch{call.reject(error.localizedDescription)}}}
 @objc func deleteSpeechFile(_ call: CAPPluginCall){main{guard let raw=call.getString("url"),let u=URL(string:raw),u==self.speechFile else{call.resolve();return};try? FileManager.default.removeItem(at:u);self.speechFile=nil;call.resolve()}}
 @objc func speechAvailable(_ call: CAPPluginCall){if #available(iOS 26, *){call.resolve(["available":SpeechTranscriber.isAvailable])}else{call.resolve(["available":false])}}
 @objc func transcribeFile(_ call: CAPPluginCall){
  guard let raw=call.getString("url"),let u=URL(string:raw),u.isFileURL,u==speechFile else{call.reject("Invalid speech file");return}
  guard #available(iOS 26, *) else{call.reject("Apple Speech needs iOS 26 or later");return}
  Task{
   do{
    let authorized=await withCheckedContinuation{(cont: CheckedContinuation<Bool,Never>) in SFSpeechRecognizer.requestAuthorization{status in cont.resume(returning:status == .authorized)}}
    guard authorized else{call.reject("Speech recognition is not authorized for PodFlow");return}
    let out=try await self.runAppleTranscription(u)
    call.resolve(["duration":out.0,"lines":out.1])
   }catch{call.reject(error.localizedDescription)}
  }
 }
 @available(iOS 26, *)
 private func runAppleTranscription(_ url: URL) async throws -> (Double,[[String:Any]]) {
  let locale=Locale(identifier:"en-US")
  let transcriber=SpeechTranscriber(locale:locale,transcriptionOptions:[],reportingOptions:[],attributeOptions:[.audioTimeRange])
  let installRequest=try await AssetInventory.assetInstallationRequest(supporting:[transcriber])
  if let installRequest{try await installRequest.downloadAndInstall()}
  let asset=AVURLAsset(url:url)
  let dur=try await asset.load(.duration).seconds
  let analyzer=SpeechAnalyzer(modules:[transcriber])
  let collector=Task{try await self.collectSpeechLines(transcriber)}
  let audioFile=try AVAudioFile(forReading:url)
  let lastSample=try await analyzer.analyzeSequence(from:audioFile)
  if let lastSample{try await analyzer.finalizeAndFinish(through:lastSample)}
  let rows=try await collector.value
  var total=dur
  if !total.isFinite,let lastRow=rows.last,let lastEnd=lastRow["end"] as? Double{total=lastEnd}
  return (total,rows)
 }
 @available(iOS 26, *)
 private func collectSpeechLines(_ transcriber: SpeechTranscriber) async throws -> [[String:Any]] {
  var rows:[[String:Any]]=[]
  for try await result in transcriber.results{
   if !result.isFinal{continue}
   if let line=self.speechLine(from:result){rows.append(line)}
  }
  return rows
 }
 @available(iOS 26, *)
 private func speechLine(from result: SpeechTranscriber.Result) -> [String:Any]? {
  let text: String=String(result.text.characters).trimmingCharacters(in:.whitespacesAndNewlines)
  if text.isEmpty{return nil}
  var start: Double?=nil
  var end: Double=0
  for run in result.text.runs{
   let range: CMTimeRange?=run.audioTimeRange
   if let range{
    let a: Double=range.start.seconds
    let b: Double=range.end.seconds
    if a.isFinite&&(start==nil||a<start!){start=a}
    if b.isFinite&&b>end{end=b}
   }
  }
  guard let st=start,end>st else{return nil}
  let line: [String:Any]=["t":st,"end":end,"text":text]
  return line
 }
 @objc func beginFile(_ call: CAPPluginCall){main{do{try self.fileHandle?.close();if let old=self.tempFile,old != self.activeFile{try? FileManager.default.removeItem(at:old)};let ext=call.getString("ext") ?? "mp3";let safe=["mp3","m4a","aac","wav","mp4","ogg"].contains(ext) ? ext:"mp3";let u=FileManager.default.temporaryDirectory.appendingPathComponent("podflow-"+UUID().uuidString+"."+safe);FileManager.default.createFile(atPath:u.path,contents:nil);self.tempFile=u;self.fileHandle=try FileHandle(forWritingTo:u);call.resolve()}catch{call.reject(error.localizedDescription)}}}
 @objc func appendFile(_ call: CAPPluginCall){main{do{guard let s=call.getString("data"),let d=Data(base64Encoded:s),let f=self.fileHandle else{call.reject("Missing file data");return};try f.write(contentsOf:d);call.resolve()}catch{call.reject(error.localizedDescription)}}}
 @objc func finishFile(_ call: CAPPluginCall){main{do{try self.fileHandle?.close();self.fileHandle=nil;guard let u=self.tempFile else{call.reject("Missing file");return};call.resolve(["url":u.absoluteString])}catch{call.reject(error.localizedDescription)}}}
}
