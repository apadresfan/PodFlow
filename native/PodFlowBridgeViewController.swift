import Capacitor
@objc(PodFlowBridgeViewController)
class PodFlowBridgeViewController: CAPBridgeViewController {
 override func capacitorDidLoad() {
  bridge?.registerPluginInstance(PodFlowAudioPlugin())
  bridge?.registerPluginInstance(PodFlowSpeechPlugin())
 }
}
