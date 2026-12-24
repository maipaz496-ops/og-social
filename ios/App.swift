import AuthenticationServices
import UIKit
import WebKit

// Muestra la web de ÖG, que viaja dentro de la app (carpeta www), con cámara, micrófono, archivos y login externo.
private let scheme = "og"
private let host = "localhost"
private let loginScheme = "com.og.social"

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
    var window: UIWindow?

    func application(_ application: UIApplication,
                     didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        let w = UIWindow(frame: UIScreen.main.bounds)
        w.rootViewController = WebController()
        w.makeKeyAndVisible()
        window = w
        return true
    }
}

/// Entrega los archivos de la web guardados dentro de la app.
final class LocalFiles: NSObject, WKURLSchemeHandler {
    private let root = Bundle.main.bundleURL.appendingPathComponent("www").standardizedFileURL
    private let types = ["html": "text/html; charset=utf-8", "css": "text/css; charset=utf-8",
                         "js": "text/javascript; charset=utf-8", "json": "application/json; charset=utf-8",
                         "png": "image/png", "woff2": "font/woff2", "svg": "image/svg+xml"]

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url else { return }
        let path = url.path.isEmpty || url.path == "/" ? "/index.html" : url.path
        let file = root.appendingPathComponent(path).standardizedFileURL
        let data = file.path.hasPrefix(root.path + "/") ? try? Data(contentsOf: file) : nil
        let headers = ["Content-Type": types[file.pathExtension.lowercased()] ?? "application/octet-stream",
                       "Content-Length": String(data?.count ?? 0), "Cache-Control": "no-cache"]
        task.didReceive(HTTPURLResponse(url: url, statusCode: data == nil ? 404 : 200, httpVersion: "HTTP/1.1", headerFields: headers)!)
        task.didReceive(data ?? Data())
        task.didFinish()
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}
}

final class WebController: UIViewController, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler,
                           ASWebAuthenticationPresentationContextProviding {
    private var web: WKWebView!
    private var login: ASWebAuthenticationSession?
    private var barStyle: UIStatusBarStyle = .darkContent
    override var preferredStatusBarStyle: UIStatusBarStyle { barStyle }

    override func viewDidLoad() {
        super.viewDidLoad()
        let bridge = """
        window.OGNative = {
          openExternal: u => webkit.messageHandlers.og.postMessage({ do: 'open', a: String(u) }),
          share: (t, x) => webkit.messageHandlers.og.postMessage({ do: 'share', a: String(x) }),
          setBarColor: c => webkit.messageHandlers.og.postMessage({ do: 'bar', a: String(c) })
        };
        """
        let c = WKWebViewConfiguration()
        c.setURLSchemeHandler(LocalFiles(), forURLScheme: scheme)
        c.allowsInlineMediaPlayback = true
        c.mediaTypesRequiringUserActionForPlayback = []
        c.userContentController.addUserScript(WKUserScript(source: bridge, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        c.userContentController.add(self, name: "og")

        web = WKWebView(frame: view.bounds, configuration: c)
        web.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        web.navigationDelegate = self
        web.uiDelegate = self
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.scrollView.bounces = false
        web.allowsLinkPreview = false
        web.isOpaque = false
        paint("#fbf8fc")
        view.addSubview(web)
        web.load(URLRequest(url: URL(string: "\(scheme)://\(host)/index.html")!))
    }

    // MARK: Pedidos de la página

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.securityOrigin.protocol == scheme,
              let body = message.body as? [String: Any], let action = body["do"] as? String, let a = body["a"] as? String else { return }
        switch action {
        case "open": if let u = URL(string: a) { isLogin(u) ? startLogin(u) : openOutside(u) }
        case "share":
            let sheet = UIActivityViewController(activityItems: [a], applicationActivities: nil)
            sheet.popoverPresentationController?.sourceView = view
            show(sheet)
        case "bar": paint(a)
        default: break
        }
    }

    private func isLogin(_ u: URL) -> Bool {
        u.scheme == "https" && u.path.hasSuffix("/authorize") && (u.query ?? "").contains(loginScheme)
    }

    private func startLogin(_ u: URL) {
        let s = ASWebAuthenticationSession(url: u, callbackURLScheme: loginScheme) { [weak self] back, _ in
            guard let back = back,
                  let json = try? JSONSerialization.data(withJSONObject: [back.absoluteString]),
                  let list = String(data: json, encoding: .utf8) else { return }
            DispatchQueue.main.async { self?.web.evaluateJavaScript("void ogNativeLogin(\(list)[0])", completionHandler: nil) }
        }
        s.presentationContextProvider = self
        login = s
        s.start()
    }

    func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor { view.window ?? ASPresentationAnchor() }

    private func openOutside(_ u: URL) {
        guard ["https", "http", "mailto", "tel"].contains(u.scheme ?? "") else { return }
        UIApplication.shared.open(u)
    }

    private func paint(_ hex: String) {
        guard hex.count == 7, hex.hasPrefix("#"), let n = Int(hex.dropFirst(), radix: 16) else { return }
        let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255
        let color = UIColor(red: CGFloat(r) / 255, green: CGFloat(g) / 255, blue: CGFloat(b) / 255, alpha: 1)
        view.backgroundColor = color
        web.backgroundColor = color
        barStyle = r * 3 + g * 6 + b > 1280 ? .darkContent : .lightContent
        setNeedsStatusBarAppearanceUpdate()
    }

    private func show(_ c: UIViewController) {
        var top: UIViewController = self
        while let p = top.presentedViewController { top = p }
        top.present(c, animated: true)
    }

    // MARK: Navegación

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let u = action.request.url else { return decisionHandler(.cancel) }
        if u.scheme == scheme || u.scheme == "about" || u.scheme == "blob" || action.targetFrame?.isMainFrame == false { return decisionHandler(.allow) }
        openOutside(u)
        decisionHandler(.cancel)
    }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let u = action.request.url { openOutside(u) }
        return nil
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { webView.reload() }

    // MARK: Cámara y micrófono (iPhone igual le pregunta a la persona)

    func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin, initiatedByFrame frame: WKFrameInfo,
                 type: WKMediaCaptureType, decisionHandler: @escaping (WKPermissionDecision) -> Void) {
        decisionHandler(origin.protocol == scheme && origin.host == host ? .grant : .deny)
    }

    // MARK: Avisos de la página

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo,
                 completionHandler: @escaping () -> Void) {
        let a = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        a.addAction(UIAlertAction(title: "Aceptar", style: .default) { _ in completionHandler() })
        show(a)
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo,
                 completionHandler: @escaping (Bool) -> Void) {
        let a = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        a.addAction(UIAlertAction(title: "Cancelar", style: .cancel) { _ in completionHandler(false) })
        a.addAction(UIAlertAction(title: "Aceptar", style: .default) { _ in completionHandler(true) })
        show(a)
    }

    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (String?) -> Void) {
        let a = UIAlertController(title: nil, message: prompt, preferredStyle: .alert)
        a.addTextField { $0.text = defaultText }
        a.addAction(UIAlertAction(title: "Cancelar", style: .cancel) { _ in completionHandler(nil) })
        a.addAction(UIAlertAction(title: "Aceptar", style: .default) { [weak a] _ in completionHandler(a?.textFields?.first?.text) })
        show(a)
    }
}
