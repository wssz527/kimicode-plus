package desktop

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"net/http"
	"net/url"
	"path/filepath"
	"regexp"
	"strconv"
	"time"

	"github.com/coder/websocket"
)

var windowsNodeTargetPath = regexp.MustCompile(`^/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$`)

func windowsNodeTarget(targets []WindowsCDPTarget, port int) (string, error) {
	if len(targets) == 1 && targets[0].Type == "node" {
		u, err := url.Parse(targets[0].WebSocketDebuggerURL)
		if err == nil && u.Scheme == "ws" && u.Host == "127.0.0.1:"+strconv.Itoa(port) &&
			u.User == nil && windowsNodeTargetPath.MatchString(u.EscapedPath()) && u.RawQuery == "" && u.Fragment == "" {
			return u.String(), nil
		}
	}
	return "", errors.New("Windows 主进程没有提供可验证的本机 Node 调试目标")
}

func windowsInspectorClosed(port int) bool {
	conn, err := net.DialTimeout("tcp4", net.JoinHostPort("127.0.0.1", strconv.Itoa(port)), 250*time.Millisecond)
	if err != nil {
		return true
	}
	conn.Close()
	return false
}

const inspectorCloseGuidance = "临时调试端口未能确认关闭，请正常退出并重新打开 Kimi Code"

// ensureWindowsInspectorClosed is the last line of defence for the temporary
// main-process debugging port. A trigger that fails before a session exists would
// otherwise leave port 9229 listening on the client with nothing left to close
// it. Ownership is verified first: a port held by anything other than the
// expected host process is never touched.
func ensureWindowsInspectorClosed(port, hostPID int, verify func(context.Context) error) error {
	if windowsInspectorClosed(port) {
		return nil
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if verify != nil {
		if err := verify(ctx); err != nil {
			return errors.Join(errors.New(inspectorCloseGuidance), err)
		}
	}
	closeViaEndpoint(ctx, port, hostPID)
	deadline := time.Now().Add(3 * time.Second)
	for {
		if windowsInspectorClosed(port) {
			return nil
		}
		if time.Now().After(deadline) {
			return errors.New(inspectorCloseGuidance)
		}
		select {
		case <-ctx.Done():
			return errors.New(inspectorCloseGuidance)
		case <-time.After(50 * time.Millisecond):
		}
	}
}

// closeViaEndpoint finds the node target on the port and asks the host itself to
// close the inspector. Every step is best effort: the caller polls the port to
// learn whether it actually took effect.
func closeViaEndpoint(ctx context.Context, port, hostPID int) {
	var targets []WindowsCDPTarget
	if err := fetchWindowsCDPJSON(ctx, port, "/json/list", &targets); err != nil {
		return
	}
	endpoint, err := windowsNodeTarget(targets, port)
	if err != nil {
		return
	}
	client := &http.Client{Transport: &http.Transport{}, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	conn, _, err := websocket.Dial(ctx, endpoint, &websocket.DialOptions{HTTPClient: client})
	if err != nil {
		return
	}
	defer conn.CloseNow()
	session := &CDP{conn: conn, pending: map[int]chan cdpResponse{}, closed: make(chan struct{})}
	go session.read()
	_, _ = session.Evaluate(ctx, closeInspectorExpression(hostPID))
}

func attachWindowsMain(ctx context.Context, opts WindowsCDPAttachOptions, dataDir string, port int, verify func(context.Context) error) (attached *AttachResult, attachErr error) {
	ctx, cancel := context.WithTimeout(ctx, 12*time.Second)
	defer cancel()
	if err := verify(ctx); err != nil {
		return nil, err
	}
	var targets []WindowsCDPTarget
	if err := fetchWindowsCDPJSON(ctx, port, "/json/list", &targets); err != nil {
		return nil, errors.Join(err, ensureWindowsInspectorClosed(port, opts.HostPID, verify))
	}
	endpoint, err := windowsNodeTarget(targets, port)
	if err != nil {
		return nil, errors.Join(err, ensureWindowsInspectorClosed(port, opts.HostPID, verify))
	}
	if err := verify(ctx); err != nil {
		return nil, errors.Join(err, ensureWindowsInspectorClosed(port, opts.HostPID, verify))
	}
	client := &http.Client{Transport: &http.Transport{}, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	conn, _, err := websocket.Dial(ctx, endpoint, &websocket.DialOptions{HTTPClient: client})
	if err != nil {
		// The port is open but this process never held a session on it, so the
		// only way to close it is through the endpoint the host still exposes.
		return nil, errors.Join(err, ensureWindowsInspectorClosed(port, opts.HostPID, verify))
	}
	conn.SetReadLimit(32 << 20)
	cdp := &CDP{pid: opts.HostPID, conn: conn, pending: map[int]chan cdpResponse{}, closed: make(chan struct{})}
	go cdp.read()
	defer func() {
		closeCtx, closeCancel := context.WithTimeout(context.Background(), 2*time.Second)
		defer closeCancel()
		// The close expression makes the host close the inspector itself; the
		// local socket drop must not race the poll below, so both happen before
		// waiting for the port to disappear.
		_, _ = cdp.Evaluate(closeCtx, closeInspectorExpression(opts.HostPID))
		_ = conn.CloseNow()
		deadline := time.Now().Add(2 * time.Second)
		for !windowsInspectorClosed(port) {
			if time.Now().After(deadline) {
				attached = nil
				attachErr = errors.Join(attachErr, errors.New("Windows 临时主进程调试端口未关闭"))
				return
			}
			time.Sleep(50 * time.Millisecond)
		}
	}()
	if _, err := cdp.Evaluate(ctx, inspectorDeadlineExpression(opts.HostPID)); err != nil {
		return nil, err
	}
	var identity struct {
		AppVersion string `json:"appVersion"`
		Electron   string `json:"electron"`
		Ready      bool   `json:"ready"`
	}
	for {
		raw, err := cdp.Evaluate(ctx, `(()=>{const load=typeof require==='function'?require:process.mainModule.require.bind(process.mainModule);const{app,webContents}=load('electron');const isMain=url=>{if(!url.startsWith('app://renderer/')||/screenshot|browser-overlay|browser-control/.test(url))return false;const p=url.slice('app://renderer/'.length).split(/[?#]/)[0];return p==='index.html'||!p.endsWith('.html');};return{appVersion:app.getVersion(),electron:process.versions.electron,ready:webContents.getAllWebContents().some(w=>!w.isDestroyed()&&isMain(w.getURL())&&!w.isLoadingMainFrame())};})()`)
		if err != nil {
			return nil, err
		}
		if err := json.Unmarshal(raw, &identity); err != nil {
			return nil, err
		}
		if identity.Ready {
			break
		}
		select {
		case <-ctx.Done():
			return nil, ctx.Err()
		case <-time.After(100 * time.Millisecond):
		}
	}
	var resolved HostUIAssets
	if opts.PreResolved != nil {
		resolved = *opts.PreResolved
	} else {
		var resErr error
		resolved, resErr = ResolveHostUIAssets(dataDir, opts.CoreVersion, DefaultHostUIKeys())
		if resErr != nil {
			return nil, resErr
		}
	}
	runtimePath, err := filepath.Abs(filepath.Join(dataDir, "runtime.json"))
	if err != nil {
		return nil, err
	}
	appVersion := identity.AppVersion
	if opts.Profile != "" && opts.AppVersionOverride != "" {
		appVersion = opts.AppVersionOverride
	}
	tryEval := func(evalCtx context.Context, assets HostUIAssets) (*AttachResult, error) {
		configMap := map[string]any{
			"coreURL": opts.CoreURL, "pairingToken": opts.PairingToken, "runtimePath": runtimePath,
			"windowsMainBridge": true,
			"expectedApp":       identity.AppVersion, "expectedElectron": identity.Electron, "reportedApp": appVersion,
			"moduleSource": assets.ModuleJS, "cssSource": assets.CSS, "rendererSource": assets.RendererBundle,
			"bundleHash":   assets.BundleHash,
			"hostUiSource": assets.Source, "hostUiVersion": assets.Version,
		}
		if opts.CoreVersion != "" {
			configMap["coreVersion"] = opts.CoreVersion
		}
		config, cfgErr := json.Marshal(configMap)
		if cfgErr != nil {
			return nil, cfgErr
		}
		raw, evalErr := cdp.Evaluate(evalCtx, "("+bootstrapSource+")("+string(config)+")")
		if evalErr != nil {
			return nil, fmt.Errorf("Windows 主进程增强桥接入失败：%w", evalErr)
		}
		var result AttachResult
		if unmarshalErr := json.Unmarshal(raw, &result); unmarshalErr != nil {
			return nil, unmarshalErr
		}
		if opts.AuditClients != nil {
			if alerts, auditErr := opts.AuditClients(evalCtx, opts.DebugPort, opts.HostPID); auditErr == nil {
				result.DebugPortWarning = FormatDebugClientAlerts(alerts)
			}
		}
		result.bundleHash = assets.BundleHash
		return windowsMainResult(result, opts)
	}
	firstCtx, firstCancel := hostUIEvalContext(ctx, resolved.Source == "hot-update")
	res, err := tryEval(firstCtx, resolved)
	firstCancel()
	if err != nil && resolved.Source == "hot-update" && !isHostUIApplyReattach(ctx) && !errors.Is(ctx.Err(), context.Canceled) {
		// The whole attach window (12s) belongs to the hot-update attempt; the
		// embedded retry must not inherit a deadline the hung eval already
		// consumed, so it runs on its own budget detached from that attempt
		// while still honouring real caller cancellation.
		retryCtx, retryCancel := hostUIFallbackContext(ctx)
		cleanupCtx, cleanupCancel := context.WithTimeout(context.WithoutCancel(retryCtx), 3*time.Second)
		_, _ = cdp.Evaluate(cleanupCtx, `(async()=>{if(globalThis.__ekdNative?.cleanup){await globalThis.__ekdNative.cleanup();return true;}return false;})()`)
		cleanupCancel()
		quarantineReason := "外部 host-ui 资源包注入宿主失败，已隔离并回退内嵌版本：" + err.Error()
		if quarantineErr := QuarantineFailedHostUIBundle(dataDir, resolved.ContentDigest, quarantineReason); quarantineErr != nil {
			quarantineReason = errors.Join(errors.New(quarantineReason), fmt.Errorf("隔离失败的外部界面包失败：%w", quarantineErr)).Error()
		}
		if embedded, embErr := resolveEmbeddedHostUIAssets(quarantineReason); embErr == nil {
			if retryRes, retryErr := tryEval(retryCtx, embedded); retryErr == nil {
				retryCancel()
				return retryRes, nil
			} else {
				err = errors.Join(err, fmt.Errorf("回退内嵌界面包重试仍失败：%w", retryErr))
			}
		} else {
			err = errors.Join(err, fmt.Errorf("隔离外部界面包后加载内嵌版本失败：%w", embErr))
		}
		retryCancel()
	}
	return res, err
}

func windowsMainResult(result AttachResult, opts WindowsCDPAttachOptions) (*AttachResult, error) {
	if result.Status != "installed" || result.Transport != "main-loopback-rpc" || result.Protocol != 1 {
		return nil, errors.New("Windows 宿主未确认主进程桥已安装")
	}
	if opts.Profile != "" && opts.AppVersionOverride != "" {
		result.AppVersion = opts.AppVersionOverride
	}
	result.Verified = IsVerifiedHost(result.AppVersion, result.Electron)
	result.VersionNote = HostVersionNote(result.AppVersion, result.Electron)
	result.HostPID = opts.HostPID
	result.Platform = "windows"
	result.Daily = opts.Daily
	result.DebugPort = opts.DebugPort
	result.DOMRevision = 1
	return &result, nil
}
