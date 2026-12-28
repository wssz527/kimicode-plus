package desktop

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"image"
	_ "image/gif"
	"image/jpeg"
	_ "image/png"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"sync"
	"time"

	_ "golang.org/x/image/bmp"
	"golang.org/x/image/draw"
	_ "golang.org/x/image/webp"
)

type NativeMedia struct {
	Kind      string `json:"kind"`
	FileID    string `json:"file_id,omitempty"`
	URL       string `json:"url,omitempty"`
	MediaType string `json:"media_type,omitempty"`
}

var (
	safeMediaID     = regexp.MustCompile(`^[A-Za-z0-9_-]{3,160}$`)
	imageTagPattern = regexp.MustCompile(`(?i)</?image\b[^>]*>`)
)

func (k *KAPClient) GetBinary(ctx context.Context, path string, maxBytes int64) ([]byte, string, error) {
	if !strings.HasPrefix(path, "/") || strings.Contains(path, "..") {
		return nil, "", errors.New("官方接口路径无效")
	}
	if ctx == nil {
		ctx = context.Background()
	}
	ctx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	raw, mime, err := k.fetchMedia(ctx, path, maxBytes)
	if err != nil && retryableRequest(ctx, http.MethodGet, err) {
		k.invalidate()
		return k.fetchMedia(ctx, path, maxBytes)
	}
	return raw, mime, err
}

func (k *KAPClient) fetchMedia(ctx context.Context, path string, maxBytes int64) ([]byte, string, error) {
	if err := ctx.Err(); err != nil {
		return nil, "", err
	}
	base, token, err := k.endpoint()
	if err != nil {
		return nil, "", err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, base+NativeAPI+path, nil)
	if err != nil {
		return nil, "", err
	}
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("Accept", "image/*,application/octet-stream;q=0.8")
	resp, err := noRedirectHTTPClient(k.client).Do(req)
	if err != nil {
		return nil, "", &kapTransportError{message: "无法连接官方会话服务", cause: err, sent: !unsentFailure(err)}
	}
	defer resp.Body.Close()
	switch {
	case resp.StatusCode == http.StatusUnauthorized:
		return nil, "", &NativeError{Code: "NATIVE_UNAUTHORIZED", Message: "官方会话服务拒绝了当前访问凭据，请重新打开客户端", Status: resp.StatusCode}
	case resp.StatusCode >= 300 && resp.StatusCode < 400:
		return nil, "", &NativeError{Code: "NATIVE_REDIRECT", Message: "官方媒体接口返回异常重定向", Status: http.StatusBadGateway}
	case resp.StatusCode != http.StatusOK:
		return nil, "", &NativeError{Code: "NATIVE_MEDIA_UNAVAILABLE", Message: fmt.Sprintf("官方媒体读取返回 HTTP %d", resp.StatusCode), Status: resp.StatusCode}
	}
	if resp.ContentLength > maxBytes {
		return nil, "", errors.New("图片文件超过大小限制")
	}
	raw, err := io.ReadAll(io.LimitReader(resp.Body, maxBytes+1))
	if err != nil {
		return nil, "", &kapTransportError{message: "官方会话服务在响应中断开", cause: err, sent: true}
	}
	if int64(len(raw)) > maxBytes {
		return nil, "", errors.New("图片文件超过大小限制")
	}
	cfg, format, err := image.DecodeConfig(bytes.NewReader(raw))
	if err != nil {
		return nil, "", errors.New("图片格式无效或暂不支持")
	}
	switch format {
	case "png", "jpeg", "gif", "webp", "bmp":
	default:
		return nil, "", errors.New("不支持此图片类型")
	}
	if cfg.Width <= 0 || cfg.Height <= 0 || cfg.Width > 16384 || cfg.Height > 16384 || int64(cfg.Width)*int64(cfg.Height) > 32_000_000 {
		return nil, "", errors.New("图片尺寸超过预览上限")
	}
	return raw, "image/" + format, nil
}

type mediaThumbCache struct {
	mu      sync.Mutex
	closed  bool
	entries map[string][]byte
	order   []string
}

func (c *mediaThumbCache) close() {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.closed = true
	c.entries = nil
	c.order = nil
}

func (c *mediaThumbCache) get(key string) []byte {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.entries[key]
}

func (c *mediaThumbCache) put(key string, data []byte) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.closed {
		return
	}
	if c.entries == nil {
		c.entries = make(map[string][]byte)
	}
	if _, exists := c.entries[key]; !exists {
		c.order = append(c.order, key)
	}
	c.entries[key] = data
	if len(c.order) > 192 {
		delete(c.entries, c.order[0])
		c.order = c.order[1:]
	}
}

func (m NativeMedia) isImage() bool {
	return m.Kind == "image" || (m.Kind == "" && (m.MediaType == "" || strings.HasPrefix(m.MediaType, "image/")))
}

func toolImageReferences(media []NativeMedia) []NativeMedia {
	var refs []NativeMedia
	for _, m := range media {
		if !m.isImage() {
			continue
		}
		if m.FileID == "" && strings.HasPrefix(m.URL, "kimi-file://") {
			m.FileID, _, _ = strings.Cut(strings.TrimPrefix(m.URL, "kimi-file://"), "?")
		}
		if safeMediaID.MatchString(m.FileID) {
			refs = append(refs, NativeMedia{Kind: "image", FileID: m.FileID})
			continue
		}
		header, data, ok := strings.Cut(m.URL, ",")
		if !ok || len(data) > base64.StdEncoding.EncodedLen(32<<20) {
			continue
		}
		switch strings.ToLower(header) {
		case "data:image/png;base64", "data:image/jpeg;base64", "data:image/jpg;base64", "data:image/gif;base64", "data:image/webp;base64", "data:image/bmp;base64", "data:image/avif;base64":
			refs = append(refs, NativeMedia{Kind: "image", URL: m.URL})
		}
	}
	return refs
}

func (s *NativeService) sessionContextMedia(ctx context.Context, input map[string]any) (any, error) {
	id, _ := input["id"].(string)
	if err := validateSessionOpenID(id); err != nil {
		return nil, err
	}
	size := min(100, max(1, intInput(input, "size", 50)))
	before := intInput(input, "before", 0)
	var raw json.RawMessage
	for {
		query := fmt.Sprintf("/sessions/%s/agents/main/turns?page_size=%d", url.PathEscape(id), size)
		if before > 0 {
			query += fmt.Sprintf("&before_ordinal=%d", before)
		}
		var err error
		raw, err = s.kap.Request(ctx, http.MethodGet, query, nil)
		if err != nil {
			return nil, err
		}
		if len(raw) != maxKAPResponseBytes || json.Valid(raw) {
			break
		}
		if size == 1 {
			return nil, &NativeError{Code: "MEDIA_TURN_TOO_LARGE", Status: http.StatusRequestEntityTooLarge, Message: "单个会话回合超过图片预览读取上限"}
		}
		size = max(1, size/4)
	}
	type compactItem struct {
		Index int           `json:"index"`
		ID    string        `json:"id"`
		Type  string        `json:"type"`
		Name  string        `json:"name,omitempty"`
		Media []NativeMedia `json:"media,omitempty"`
	}
	type compactTurn struct {
		TurnID  string        `json:"turnId"`
		Ordinal *int64        `json:"ordinal,omitempty"`
		Items   []compactItem `json:"items"`
	}
	page, err := decodeNative[struct {
		Turns []struct {
			TurnID  string `json:"turn_id"`
			Ordinal *int64 `json:"ordinal"`
			Items   []struct {
				ID    string        `json:"item_id"`
				Type  string        `json:"type"`
				Name  string        `json:"name"`
				Media []NativeMedia `json:"media"`
			} `json:"items"`
		} `json:"turns"`
		HasMore bool `json:"has_more"`
	}](raw, "会话图片列表")
	if err != nil {
		return nil, err
	}
	turns := make([]compactTurn, 0, len(page.Turns))
	var nextBefore *int64
	for _, turn := range page.Turns {
		ct := compactTurn{TurnID: turn.TurnID, Ordinal: turn.Ordinal, Items: make([]compactItem, len(turn.Items))}
		for i, it := range turn.Items {
			ct.Items[i] = compactItem{Index: i, ID: it.ID, Type: it.Type}
			if it.Type == "tool_call" {
				ct.Items[i].Name = it.Name
				ct.Items[i].Media = toolImageReferences(it.Media)
			}
		}
		turns = append(turns, ct)
		if turn.Ordinal != nil && (nextBefore == nil || *turn.Ordinal < *nextBefore) {
			nextBefore = turn.Ordinal
		}
	}
	return map[string]any{"sessionId": id, "turns": turns, "hasMore": page.HasMore && nextBefore != nil && *nextBefore > 0, "nextBefore": nextBefore}, nil
}

func (s *NativeService) sessionMediaImage(ctx context.Context, input map[string]any) (any, error) {
	id, _ := input["id"].(string)
	if err := validateSessionOpenID(id); err != nil {
		return nil, err
	}
	fileID, _ := input["fileId"].(string)
	if !safeMediaID.MatchString(fileID) {
		return nil, &NativeError{Code: "MEDIA_ID_INVALID", Status: http.StatusBadRequest, Message: "图片标识无效"}
	}
	thumb := input["thumb"] == true
	cacheKey := id + "\x00" + fileID
	cachedThumbnail := func() map[string]any {
		if thumb {
			if cached := s.mediaThumbs.get(cacheKey); cached != nil {
				return map[string]any{"mimeType": "image/jpeg", "base64": base64.StdEncoding.EncodeToString(cached)}
			}
		}
		return nil
	}
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	if err := s.ctx.Err(); err != nil {
		return nil, err
	}
	if hit := cachedThumbnail(); hit != nil {
		return hit, nil
	}
	select {
	case s.mediaReads <- struct{}{}:
		defer func() { <-s.mediaReads }()
	case <-ctx.Done():
		return nil, ctx.Err()
	case <-s.ctx.Done():
		return nil, s.ctx.Err()
	}
	if hit := cachedThumbnail(); hit != nil {
		return hit, nil
	}
	raw, ct, err := s.kap.GetBinary(ctx, "/sessions/"+url.PathEscape(id)+"/media/"+url.PathEscape(fileID), 32<<20)
	if err != nil {
		return nil, err
	}
	if thumb {
		raw, err = makeContextThumbnail(raw)
		if err != nil {
			return nil, errors.New("无法生成图片缩略图")
		}
		ct = "image/jpeg"
		s.mediaThumbs.put(cacheKey, raw)
	}
	return map[string]any{"mimeType": ct, "base64": base64.StdEncoding.EncodeToString(raw)}, nil
}

func makeContextThumbnail(raw []byte) ([]byte, error) {
	src, _, err := image.Decode(bytes.NewReader(raw))
	if err != nil {
		return nil, err
	}
	w, h := src.Bounds().Dx(), src.Bounds().Dy()
	if w > 256 {
		w, h = 256, max(1, h*256/w)
	}
	if h > 192 {
		w, h = max(1, w*192/h), 192
	}
	dst := image.NewRGBA(image.Rect(0, 0, w, h))
	draw.Draw(dst, dst.Bounds(), image.White, image.Point{}, draw.Src)
	draw.ApproxBiLinear.Scale(dst, dst.Bounds(), src, src.Bounds(), draw.Over, nil)
	var out bytes.Buffer
	if err := jpeg.Encode(&out, dst, &jpeg.Options{Quality: 78}); err != nil {
		return nil, err
	}
	return out.Bytes(), nil
}

func cleanToolImageMarkup(text string) string {
	cleaned := imageTagPattern.ReplaceAllString(text, "")
	if strings.TrimSpace(cleaned) == "" {
		return "（已返回图片）"
	}
	return cleaned
}
