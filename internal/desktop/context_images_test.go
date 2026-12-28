package desktop

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"errors"
	"hash/crc32"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"enhancedkimi/internal/storage"
)

func TestContextMediaCompactAndImagePayload(t *testing.T) {
	var pngBuf bytes.Buffer
	src := image.NewRGBA(image.Rect(0, 0, 600, 400))
	for y := 0; y < 400; y++ {
		for x := 0; x < 600; x++ {
			src.Set(x, y, color.RGBA{R: uint8(x % 255), G: uint8(y % 255), B: 180, A: 255})
		}
	}
	_ = png.Encode(&pngBuf, src)
	var mediaHits atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer synthetic" {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		switch {
		case strings.HasSuffix(r.URL.Path, "/agents/main/turns"):
			writeNativeTestEnvelope(w, map[string]any{
				"turns": []any{map[string]any{
					"turn_id": "t1", "ordinal": 9,
					"items": []any{
						map[string]any{"item_id": "txt0", "type": "assistant_message", "text": strings.Repeat("长文本", 500)},
						map[string]any{"item_id": "call_1", "type": "tool_call", "name": "mcp__kimi-cu__js", "output": "<image path=\"/a.png\"></image>", "media": []map[string]any{{"kind": "image", "file_id": "f_test123"}}},
					},
				}},
				"has_more": false,
			})
		case strings.HasSuffix(r.URL.Path, "/media/f_test123"):
			mediaHits.Add(1)
			w.Header().Set("Content-Type", "image/png")
			_, _ = w.Write(pngBuf.Bytes())
		default:
			w.WriteHeader(http.StatusNotFound)
			writeNativeTestEnvelope(w, map[string]any{})
		}
	}))
	t.Cleanup(server.Close)
	db, err := storage.Open(filepath.Join(t.TempDir(), "media2.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	kap := NewKAPClient("")
	kap.base, kap.token = server.URL, "synthetic"
	svc, err := NewNativeService(db, kap, t.TempDir(), func() bool { return false })
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(svc.Close)
	ctx := t.Context()

	res, err := svc.Action(ctx, "sessions.contextMedia", json.RawMessage(`{"id":"s1"}`))
	if err != nil {
		t.Fatal(err)
	}
	rawJSON, _ := json.Marshal(res)
	if bytes.Contains(rawJSON, []byte("长文本")) {
		t.Fatal("context media must not carry assistant text")
	}
	var parsed struct {
		Turns []struct {
			Items []struct {
				Index int           `json:"index"`
				ID    string        `json:"id"`
				Media []NativeMedia `json:"media"`
			} `json:"items"`
		} `json:"turns"`
	}
	if err := json.Unmarshal(rawJSON, &parsed); err != nil {
		t.Fatal(err)
	}
	if len(parsed.Turns) != 1 {
		t.Fatalf("turns = %d", len(parsed.Turns))
	}
	items := parsed.Turns[0].Items
	if len(items) != 2 || items[0].Index != 0 || items[0].ID != "txt0" || len(items[0].Media) != 0 || items[1].Index != 1 || items[1].ID != "call_1" {
		t.Fatalf("unexpected compact items: %+v", items)
	}
	media := items[1].Media
	if len(media) != 1 || media[0].FileID != "f_test123" {
		t.Fatalf("media lost: %+v", media)
	}

	bad := []string{`{"id":"s1","fileId":"../secret"}`, `{"id":"s1","fileId":"a/b"}`, `{"id":"","fileId":"f_test123"}`}
	for _, payload := range bad {
		if _, err := svc.Action(ctx, "sessions.mediaImage", json.RawMessage(payload)); err == nil {
			t.Fatalf("expected rejection for %s", payload)
		}
	}

	for i := 0; i < 2; i++ {
		out, err := svc.Action(ctx, "sessions.mediaImage", json.RawMessage(`{"id":"s1","fileId":"f_test123","thumb":true}`))
		if err != nil {
			t.Fatal(err)
		}
		m := out.(map[string]any)
		if m["mimeType"] != "image/jpeg" {
			t.Fatalf("thumb mime %v", m["mimeType"])
		}
		raw, err := base64.StdEncoding.DecodeString(m["base64"].(string))
		if err != nil {
			t.Fatal(err)
		}
		img, err := jpeg.Decode(bytes.NewReader(raw))
		if err != nil {
			t.Fatal(err)
		}
		if img.Bounds().Dx() > 256 || img.Bounds().Dy() > 192 || img.Bounds().Dx() != 256 || img.Bounds().Dy() != 170 {
			t.Fatalf("thumb dimensions %v", img.Bounds())
		}
	}
	if mediaHits.Load() != 1 {
		t.Fatalf("expected one KAP fetch for cached thumb, got %d", mediaHits.Load())
	}

	full, err := svc.Action(ctx, "sessions.mediaImage", json.RawMessage(`{"id":"s1","fileId":"f_test123"}`))
	if err != nil {
		t.Fatal(err)
	}
	fm := full.(map[string]any)
	fb, _ := base64.StdEncoding.DecodeString(fm["base64"].(string))
	if fm["mimeType"] != "image/png" || !bytes.Equal(fb, pngBuf.Bytes()) {
		t.Fatal("full image bytes changed")
	}
	if _, _, err := kap.GetBinary(ctx, "/../x", 1024); err == nil {
		t.Fatal("GetBinary path traversal accepted")
	}

	turn := NativeTurn{TurnID: "t1", Items: []NativeItem{{ItemID: "c1", Type: "tool_call", Name: "Read", Status: "ended", Outcome: "completed", Stage: "done", Output: `<image path="/tmp/a.png"></image>`, Media: []NativeMedia{{Kind: "image", FileID: "f_test123"}}}}}
	msgs := turnMessages(turn)
	if len(msgs) != 1 || msgs[0].Text != "（已返回图片）" || len(msgs[0].ToolCalls) != 1 {
		t.Fatalf("unexpected preview: %+v", msgs)
	}
	if data, _ := json.Marshal(msgs); bytes.Contains(data, []byte("f_test123")) {
		t.Fatal("ordinary session views must not include media payloads")
	}
	other := &NativeService{kap: kap, ctx: ctx, mediaReads: make(chan struct{}, 2)}
	if _, err := other.sessionMediaImage(ctx, map[string]any{"id": "s1", "fileId": "f_test123", "thumb": true}); err != nil || mediaHits.Load() != 3 {
		t.Fatalf("thumbnail cache crossed services: %d, %v", mediaHits.Load(), err)
	}
}

func TestContextMediaCachedThumbnailSkipsBusyReaders(t *testing.T) {
	ctx, cancel := context.WithTimeout(t.Context(), time.Second)
	defer cancel()
	svc := &NativeService{ctx: t.Context(), mediaReads: make(chan struct{}, 2)}
	svc.mediaReads <- struct{}{}
	svc.mediaReads <- struct{}{}
	svc.mediaThumbs.put("s1\x00f_123", []byte("cached"))
	out, err := svc.sessionMediaImage(ctx, map[string]any{"id": "s1", "fileId": "f_123", "thumb": true})
	if err != nil || out.(map[string]any)["base64"] != base64.StdEncoding.EncodeToString([]byte("cached")) {
		t.Fatalf("cached thumbnail blocked by busy readers: %v %v", out, err)
	}
}

func TestContextMediaOversizedPageKeepsCursor(t *testing.T) {
	var calls atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		if r.URL.Query().Get("before_ordinal") == "41" {
			writeNativeTestEnvelope(w, map[string]any{"turns": []any{map[string]any{"items": []any{map[string]any{"text": strings.Repeat("y", maxKAPResponseBytes)}}}}})
			return
		}
		if r.URL.Query().Get("before_ordinal") != "42" {
			t.Errorf("lost cursor %q", r.URL.RawQuery)
		}
		switch r.URL.Query().Get("page_size") {
		case "2":
			writeNativeTestEnvelope(w, map[string]any{"turns": []any{map[string]any{"items": []any{map[string]any{"text": strings.Repeat("x", 8<<20)}}}}})
		case "1":
			writeNativeTestEnvelope(w, map[string]any{"turns": []any{map[string]any{"turn_id": "last", "ordinal": 41}}, "has_more": true})
		default:
			t.Errorf("unexpected page size %q", r.URL.RawQuery)
		}
	}))
	defer server.Close()
	kap := NewKAPClient("")
	kap.base, kap.token = server.URL, "synthetic"
	svc := &NativeService{kap: kap}
	page, err := svc.sessionContextMedia(t.Context(), map[string]any{"id": "s1", "size": float64(2), "before": float64(42)})
	if err != nil {
		t.Fatal(err)
	}
	result := page.(map[string]any)
	if calls.Load() != 2 || result["hasMore"] != true || *result["nextBefore"].(*int64) != 41 {
		t.Fatalf("page = %#v, calls = %d", page, calls.Load())
	}
	_, err = svc.sessionContextMedia(t.Context(), map[string]any{"id": "s1", "size": 1, "before": 41})
	var native *NativeError
	if !errors.As(err, &native) || native.Code != "MEDIA_TURN_TOO_LARGE" || calls.Load() != 3 {
		t.Fatalf("unexpected oversized turn response: %v, calls = %d", err, calls.Load())
	}
}

func TestContextMediaPreviewPreservesOutput(t *testing.T) {
	media := []NativeMedia{{Kind: "image"}}
	for _, tc := range []struct {
		item NativeItem
		want string
	}{
		{NativeItem{Output: "  <image href='a'/>\n"}, "  <image href='a'/>\n"},
		{NativeItem{Output: "<image>", Media: []NativeMedia{{Kind: "audio"}}}, "<image>"},
		{NativeItem{Output: "", Media: media, Stage: "done"}, "（已返回图片）"},
		{NativeItem{Output: "</IMAGE>", Media: media}, "（已返回图片）"},
		{NativeItem{Error: "<image>failed", Media: media}, "错误：<image>failed"},
		{NativeItem{Output: "  line<image></image>", Media: media}, "  line"},
	} {
		if got := renderToolPreview("c", tc.item).text; got != tc.want {
			t.Fatalf("got %q, want %q", got, tc.want)
		}
	}
}

func TestContextMediaOnlyReturnsToolImageReferences(t *testing.T) {
	item := NativeItem{Type: "tool_call", ItemID: "t", Media: []NativeMedia{{Kind: "image", URL: "data:image/png;base64,AA=="}}}
	compactCachedItem(&item, false)
	if len(item.Media) != 1 || item.Media[0].URL != "" || item.toolPreview == nil || item.toolPreview.text != "（已返回图片）" {
		t.Fatal("cached tool item must retain only the image marker")
	}
	refs := toolImageReferences([]NativeMedia{
		{Kind: "audio", FileID: "audio1"},
		{MediaType: "video/mp4", FileID: "video1"},
		{Kind: "image", URL: "https://example.invalid/a.jpg"},
		{Kind: "image", URL: "data:image/svg+xml;base64,PHN2Zz4="},
		{Kind: "image", URL: "kimi-file://f_abc?name=test"},
		{Kind: "image", FileID: "f_def", URL: "https://example.invalid/other"},
		{Kind: "image", URL: "data:image/png;base64,AA=="},
	})
	if len(refs) != 3 || refs[0].FileID != "f_abc" || refs[0].URL != "" || refs[1].FileID != "f_def" || refs[1].URL != "" || refs[2].URL != "data:image/png;base64,AA==" {
		t.Fatalf("unexpected media references: %+v", refs)
	}
}

func TestContextMediaDecodeGuardsAndRetry(t *testing.T) {
	var buf bytes.Buffer
	if err := png.Encode(&buf, image.NewNRGBA(image.Rect(0, 0, 40, 40))); err != nil {
		t.Fatal(err)
	}
	huge := bytes.Clone(buf.Bytes())
	binary.BigEndian.PutUint32(huge[16:20], 12000)
	binary.BigEndian.PutUint32(huge[20:24], 12000)
	binary.BigEndian.PutUint32(huge[29:33], crc32.ChecksumIEEE(huge[12:29]))
	var requests atomic.Int32
	webp, err := base64.StdEncoding.DecodeString("UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA")
	if err != nil {
		t.Fatal(err)
	}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "image/png")
		switch filepath.Base(r.URL.Path) {
		case "huge":
			w.Write(huge)
		case "truncated":
			w.Write(buf.Bytes()[:33])
		case "svg":
			w.Write([]byte(`<svg xmlns="http://www.w3.org/2000/svg"/>`))
		case "redirect":
			http.Redirect(w, r, "/other", 302)
		case "webp":
			w.Write(webp)
		case "retry":
			if requests.Add(1) == 1 {
				w.WriteHeader(401)
				return
			}
			w.Write(buf.Bytes())
		case "denied":
			requests.Add(1)
			w.WriteHeader(401)
		default:
			t.Errorf("unexpected request %q", r.URL.Path)
			w.WriteHeader(400)
		}
	}))
	defer server.Close()
	k := NewKAPClient("")
	k.base, k.token = server.URL, "synthetic"
	ctx := t.Context()
	svc := &NativeService{kap: k, ctx: ctx, mediaReads: make(chan struct{}, 2)}
	read := func(file string, thumb bool) (any, error) {
		return svc.sessionMediaImage(ctx, map[string]any{"id": "s1", "fileId": file, "thumb": thumb})
	}
	for _, file := range []string{"huge", "svg", "truncated"} {
		if data, err := read(file, true); err == nil || data != nil {
			t.Fatalf("unexpected thumbnail fallback for %s", file)
		}
	}
	if _, err := read("huge", false); err == nil || !strings.Contains(err.Error(), "尺寸") {
		t.Fatalf("expected dimension error, got %v", err)
	}
	var native *NativeError
	if _, err := read("redirect", false); !errors.As(err, &native) || native.Status != 502 || native.Code != "NATIVE_REDIRECT" {
		t.Fatalf("redirect: %v", err)
	}
	if _, err := read("webp", true); err != nil {
		t.Fatalf("webp: %v", err)
	}
	res, err := read("retry", true)
	if err != nil || requests.Load() != 2 {
		t.Fatalf("retry: %v hits %d", err, requests.Load())
	}
	data, err := base64.StdEncoding.DecodeString(res.(map[string]any)["base64"].(string))
	if err != nil {
		t.Fatal(err)
	}
	im, err := jpeg.Decode(bytes.NewReader(data))
	if err != nil {
		t.Fatal(err)
	}
	if r, g, b, _ := im.At(2, 2).RGBA(); min(r, g, b) < 0xf000 {
		t.Fatal("transparent thumbnail did not use white background")
	}
	if _, err := read("denied", false); err == nil || requests.Load() != 4 {
		t.Fatalf("unbounded auth retry: %v hits %d", err, requests.Load())
	}
}
