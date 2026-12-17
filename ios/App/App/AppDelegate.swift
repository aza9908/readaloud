import UIKit
import Capacitor

@UIApplicationMain
class AppDelegate: UIResponder, UIApplicationDelegate {

    var window: UIWindow?

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        // Override point for customization after application launch.
        return true
    }

    func applicationWillResignActive(_ application: UIApplication) {
        // Sent when the application is about to move from active to inactive state. This can occur for certain types of temporary interruptions (such as an incoming phone call or SMS message) or when the user quits the application and it begins the transition to the background state.
        // Use this method to pause ongoing tasks, disable timers, and invalidate graphics rendering callbacks. Games should use this method to pause the game.
    }

    func applicationDidEnterBackground(_ application: UIApplication) {
        // Use this method to release shared resources, save user data, invalidate timers, and store enough application state information to restore your application to its current state in case it is terminated later.
        // If your application supports background execution, this method is called instead of applicationWillTerminate: when the user quits.
    }

    func applicationWillEnterForeground(_ application: UIApplication) {
        // Called as part of the transition from the background to the active state; here you can undo many of the changes made on entering the background.
    }

    func applicationDidBecomeActive(_ application: UIApplication) {
        // Restart any tasks that were paused (or not yet started) while the application was inactive. If the application was previously in the background, optionally refresh the user interface.
    }

    func applicationWillTerminate(_ application: UIApplication) {
        // Called when the application is about to terminate. Save data if appropriate. See also applicationDidEnterBackground:.
    }

    func application(_ application: UIApplication,
                     configurationForConnecting connectingSceneSession: UISceneSession,
                     options: UIScene.ConnectionOptions) -> UISceneConfiguration {
        let config = UISceneConfiguration(name: "Default Configuration",
                                          sessionRole: connectingSceneSession.role)
        config.delegateClass = SceneDelegate.self
        return config
    }
}

/// The app's root view controller (Main.storyboard). The status bar follows the page's colour:
/// the web app keeps one `<meta name="theme-color">` in step with its theme (src/lib/nativeChrome.ts),
/// WKWebView publishes it as `themeColor`, and a dark page gets light status-bar text, a light page dark.
/// Before the page sets a colour the campfire shell is dark, so light text.
class BookserViewController: CAPBridgeViewController {
    private var themeObservation: NSKeyValueObservation?

    override func capacitorDidLoad() {
        super.capacitorDidLoad()
        statusBarStyle = .lightContent
        themeObservation = webView?.observe(\.themeColor, options: [.new]) { [weak self] webView, _ in
            DispatchQueue.main.async { self?.follow(webView.themeColor) }
        }
    }

    private func follow(_ color: UIColor?) {
        var red: CGFloat = 0, green: CGFloat = 0, blue: CGFloat = 0, alpha: CGFloat = 0
        var style = UIStatusBarStyle.lightContent
        if let color = color, color.getRed(&red, green: &green, blue: &blue, alpha: &alpha),
           0.2126 * red + 0.7152 * green + 0.0722 * blue >= 0.55 {
            style = .darkContent
        }
        if style != statusBarStyle { setStatusBarStyle(style) }
    }
}
