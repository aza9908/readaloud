import UIKit
import Capacitor
import ImageIO
import UniformTypeIdentifiers
import Vision

private final class BookserBridgeViewController: BookserViewController {
    override func capacitorDidLoad() {
        super.capacitorDidLoad()
        bridge?.registerPluginInstance(BookserPageReaderPlugin())
        bridge?.registerPluginInstance(BookserSubscriptionsPlugin())
    }
}

@objc(BookserPageReaderPlugin)
private final class BookserPageReaderPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "BookserPageReaderPlugin"
    let jsName = "BookserPageReader"
    let pluginMethods: [CAPPluginMethod] = [CAPPluginMethod(name: "read", returnType: CAPPluginReturnPromise)]

    private let queue = DispatchQueue(label: "kz.bookser.app.page-reader", qos: .userInitiated)
    private static let byteLimit = 1_048_576
    private static let prefix = "data:image/jpeg;base64,"

    @objc func read(_ call: CAPPluginCall) {
        guard let language = call.getString("language"), ["ru", "kk", "en"].contains(language) else {
            call.resolve(["supported": false, "text": ""])
            return
        }
        guard let image = call.getString("image"),
              image.hasPrefix(Self.prefix),
              image.utf8.count <= Self.prefix.utf8.count + 4 * ((Self.byteLimit + 2) / 3) else {
            call.reject("Expected a JPEG page up to 1 MiB.", "INVALID_IMAGE")
            return
        }
        // Serialize pages off the UI thread. No temporary files or remote fallback.
        queue.async {
            autoreleasepool {
                do {
                    let request = VNRecognizeTextRequest()
                    request.recognitionLevel = .accurate
                    request.usesLanguageCorrection = true
                    if #available(iOS 16.0, *) { request.automaticallyDetectsLanguage = false }
                    let supported = try request.supportedRecognitionLanguages()
                    guard let tag = supported.first(where: {
                        let code = $0.lowercased().replacingOccurrences(of: "_", with: "-")
                        return code == language || code.hasPrefix(language + "-")
                    }) else {
                        call.resolve(["supported": false, "text": ""])
                        return
                    }
                    request.recognitionLanguages = [tag]
                    guard let page = Self.decodePage(image) else {
                        call.reject("Invalid or oversized JPEG page.", "INVALID_IMAGE")
                        return
                    }
                    try VNImageRequestHandler(cgImage: page, options: [:]).perform([request])
                    let lines = (request.results ?? []).compactMap {
                        $0.topCandidates(1).first?.string.trimmingCharacters(in: .whitespacesAndNewlines)
                    }
                    call.resolve(["supported": true, "text": lines.filter { !$0.isEmpty }.joined(separator: "\n")])
                } catch {
                    call.reject("Could not read this page on device.", "OCR_FAILED")
                }
            }
        }
    }

    private static func decodePage(_ image: String) -> CGImage? {
        // Check the actual format and pixel budget before decoding the JPEG raster.
        guard let bytes = Data(base64Encoded: String(image.dropFirst(prefix.count))),
              !bytes.isEmpty, bytes.count <= byteLimit,
              let source = CGImageSourceCreateWithData(bytes as CFData, nil),
              CGImageSourceGetType(source) as String? == UTType.jpeg.identifier,
              CGImageSourceGetCount(source) == 1,
              let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
              let width = properties[kCGImagePropertyPixelWidth] as? Int,
              let height = properties[kCGImagePropertyPixelHeight] as? Int,
              width > 0, height > 0, width <= 32_000_000 / height else { return nil }
        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: 3200
        ]
        return CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary)
    }
}

class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }

        window = UIWindow(windowScene: windowScene)
        window?.rootViewController = BookserBridgeViewController()
        window?.makeKeyAndVisible()

        SceneDelegateProxy.shared.scene(scene, willConnectTo: session, options: connectionOptions)
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        SceneDelegateProxy.shared.scene(scene, openURLContexts: URLContexts)
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        SceneDelegateProxy.shared.scene(scene, continue: userActivity)
    }
}
