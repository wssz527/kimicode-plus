package plugins

import (
	"archive/zip"
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"mime"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
)

const (
	blobMaxFileBytes      = 8 << 20  // 8 MiB per blob
	blobMaxPluginBytes    = 32 << 20 // 32 MiB total per plugin
	blobMaxCount          = 256      // max blobs per plugin
	blobImportZipMaxBytes = 16 << 20 // 16 MiB max compressed or decompressed total per zip import
	blobImportZipMaxFiles = 64       // max files per zip import
	blobNameLimit         = 200
)

var (
	blobIDPattern = regexp.MustCompile(`^[a-f0-9]{16,64}$`)

	allowedBlobMIMEs = map[string]bool{
		"image/png":                true,
		"image/jpeg":               true,
		"image/webp":               true,
		"image/gif":                true,
		"audio/mpeg":               true,
		"audio/wav":                true,
		"audio/ogg":                true,
		"audio/webm":               true,
		"audio/mp4":                true,
		"application/json":         true,
		"application/octet-stream": true,
	}

	zipExtToBlobMIME = map[string]string{
		".png":  "image/png",
		".jpg":  "image/jpeg",
		".jpeg": "image/jpeg",
		".webp": "image/webp",
		".gif":  "image/gif",
		".mp3":  "audio/mpeg",
		".wav":  "audio/wav",
		".ogg":  "audio/ogg",
		".webm": "audio/webm",
		".m4a":  "audio/mp4",
		".json": "application/json",
	}
)

// PluginBlobMeta is the public metadata returned for a stored binary blob.
type PluginBlobMeta struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	ContentType string `json:"contentType"`
	Size        int64  `json:"size"`
	SHA256      string `json:"sha256"`
	CreatedAt   string `json:"createdAt"`
}

type pluginBlobIndex struct {
	Version int              `json:"version"`
	Items   []PluginBlobMeta `json:"items"`
}

func blobScopeDirName(source, pluginID string) string {
	if source == SourceLocal {
		return "local--" + pluginID
	}
	return "official--" + pluginID
}

func (m *Manager) pluginDataRootPath() string {
	if strings.TrimSpace(m.dataDir) == "" {
		return ""
	}
	return filepath.Join(m.dataDir, "plugin-data")
}

// openRootChild locks one named child directory of parent into a new os.Root.
// The Lstat-before-OpenRoot dance matters because os.Root paths may contain
// relative symlinks that resolve inside the root: a hostile symlink at the
// top level would otherwise be followed to wherever it points. A child that
// does not exist yields (nil, nil) when create is false; with create it is
// made first.
func openRootChild(parent *os.Root, name string, create bool) (*os.Root, error) {
	if name == "" || name == "." || name == ".." || strings.ContainsAny(name, `/\`) {
		return nil, fmt.Errorf("非法的目录段 %q", name)
	}
	info, err := parent.Lstat(name)
	if errors.Is(err, fs.ErrNotExist) {
		if !create {
			return nil, nil
		}
		if mkErr := parent.Mkdir(name, 0o700); mkErr != nil && !errors.Is(mkErr, fs.ErrExist) {
			return nil, mkErr
		}
		info, err = parent.Lstat(name)
	}
	if err != nil {
		return nil, err
	}
	if info.Mode()&os.ModeSymlink != 0 || !info.IsDir() {
		return nil, fmt.Errorf("拒绝跟随符号链接目录 %s", name)
	}
	return parent.OpenRoot(name)
}

// openPluginDataRoot returns the plugin-data root reached level by level from
// the manager's held data root. Every hop re-verifies that the child is a real
// directory, never a symlink, so a runtime path swap cannot escape.
func (m *Manager) openPluginDataRoot(create bool) (*os.Root, error) {
	if m.dataRoot == nil {
		return nil, errors.New("数据目录不可用")
	}
	return openRootChild(m.dataRoot, "plugin-data", create)
}

func (m *Manager) pluginBlobScopeDir(source, pluginID string) string {
	root := m.pluginDataRootPath()
	if root == "" {
		return ""
	}
	return filepath.Join(root, blobScopeDirName(source, pluginID))
}

func (m *Manager) openPluginBlobsRoot(source, pluginID string, create bool) (*os.Root, error) {
	if m.dataRoot == nil {
		return nil, apiError(http.StatusServiceUnavailable, "PLUGIN_STORAGE_FAILED", "插件文件存储目录不可用")
	}
	dataRoot, err := m.openPluginDataRoot(create)
	if err != nil {
		return nil, apiError(http.StatusInternalServerError, "PLUGIN_STORAGE_FAILED", "无法准备插件文件存储目录")
	}
	if dataRoot == nil {
		return nil, nil
	}
	defer dataRoot.Close()
	scopeName := blobScopeDirName(source, pluginID)
	scopeRoot, err := openRootChild(dataRoot, scopeName, create)
	if err != nil {
		return nil, apiError(http.StatusInternalServerError, "PLUGIN_STORAGE_FAILED", "无法准备插件文件存储目录")
	}
	if scopeRoot == nil {
		return nil, nil
	}
	defer scopeRoot.Close()
	blobsRoot, err := openRootChild(scopeRoot, "blobs", create)
	if err != nil {
		return nil, apiError(http.StatusInternalServerError, "PLUGIN_STORAGE_FAILED", "无法打开插件文件存储目录")
	}
	if blobsRoot == nil {
		return nil, nil
	}
	return blobsRoot, nil
}

func verifySafeExistingDirChain(parts ...string) (string, bool, error) {
	if len(parts) == 0 || strings.TrimSpace(parts[0]) == "" {
		return "", false, errors.New("数据目录不可用")
	}
	cur := filepath.Clean(parts[0])
	info, err := os.Lstat(cur)
	if errors.Is(err, fs.ErrNotExist) {
		return "", false, nil
	}
	if err != nil {
		return "", false, err
	}
	if info.Mode()&os.ModeSymlink != 0 || !info.IsDir() {
		return "", false, errors.New("基础数据目录不能是符号链接")
	}
	for _, seg := range parts[1:] {
		if seg == "" || seg == "." || seg == ".." || strings.ContainsAny(seg, `/\`) {
			return "", false, fmt.Errorf("非法的目录段 %q", seg)
		}
		next := filepath.Join(cur, seg)
		info, err := os.Lstat(next)
		if errors.Is(err, fs.ErrNotExist) {
			return "", false, nil
		}
		if err != nil {
			return "", false, err
		}
		if info.Mode()&os.ModeSymlink != 0 || !info.IsDir() {
			return "", false, fmt.Errorf("拒绝跟随符号链接目录 %s", seg)
		}
		cur = next
	}
	return cur, true, nil
}

var _ = verifySafeExistingDirChain

// stagePluginBlobDirRemoval renames the scope directory to its .removing- twin
// inside the held plugin-data root, so the rename is judged against the same
// directory handle the manager opened at startup rather than a path an
// attacker could have swapped.
func (m *Manager) stagePluginBlobDirRemoval(source, pluginID string) (string, error) {
	m.blobMu.Lock()
	defer m.blobMu.Unlock()
	if m.dataRoot == nil {
		return "", nil
	}
	dataRoot, err := m.openPluginDataRoot(false)
	if err != nil {
		return "", err
	}
	if dataRoot == nil {
		return "", nil
	}
	defer dataRoot.Close()
	scopeName := blobScopeDirName(source, pluginID)
	target := scopeName
	pending := ".removing-" + scopeName
	info, err := dataRoot.Lstat(target)
	if errors.Is(err, fs.ErrNotExist) {
		if pInfo, pErr := dataRoot.Lstat(pending); pErr == nil {
			if pInfo.Mode()&os.ModeSymlink != 0 || !pInfo.IsDir() {
				return "", errors.New("插件数据暂存目录无效或为符号链接")
			}
			return pending, nil
		} else if !errors.Is(pErr, fs.ErrNotExist) {
			return "", pErr
		}
		return "", nil
	}
	if err != nil {
		return "", err
	}
	if info.Mode()&os.ModeSymlink != 0 || !info.IsDir() {
		return "", errors.New("插件数据目录无效或为符号链接")
	}
	if pInfo, pErr := dataRoot.Lstat(pending); pErr == nil {
		if pInfo.Mode()&os.ModeSymlink != 0 {
			return "", errors.New("插件数据暂存目录是符号链接")
		}
		if err := dataRoot.RemoveAll(pending); err != nil {
			return "", err
		}
	} else if !errors.Is(pErr, fs.ErrNotExist) {
		return "", pErr
	}
	if err := dataRoot.Rename(target, pending); err != nil {
		return "", err
	}
	return pending, nil
}

// restorePluginBlobDirRemoval undoes one staged removal inside the held
// plugin-data root. The pending name must be the .removing- twin of this
// scope's directory; anything else is refused.
func (m *Manager) restorePluginBlobDirRemoval(source, pluginID, pending string) error {
	if pending == "" {
		return nil
	}
	m.blobMu.Lock()
	defer m.blobMu.Unlock()
	if m.dataRoot == nil {
		return nil
	}
	dataRoot, err := m.openPluginDataRoot(false)
	if err != nil || dataRoot == nil {
		return err
	}
	defer dataRoot.Close()
	scopeName := blobScopeDirName(source, pluginID)
	expectedPending := ".removing-" + scopeName
	if filepath.Clean(pending) != expectedPending && pending != expectedPending {
		return errors.New("待恢复的插件数据暂存路径不匹配")
	}
	pInfo, pErr := dataRoot.Lstat(expectedPending)
	if errors.Is(pErr, fs.ErrNotExist) {
		return nil
	}
	if pErr != nil {
		return pErr
	}
	if pInfo.Mode()&os.ModeSymlink != 0 || !pInfo.IsDir() {
		return errors.New("插件数据暂存目录无效或为符号链接")
	}
	target := scopeName
	if _, err := dataRoot.Lstat(target); errors.Is(err, fs.ErrNotExist) {
		return dataRoot.Rename(expectedPending, target)
	}
	return nil
}

// recoverStagedBlobDirs runs once at manager start, after the install records
// are loaded. UninstallWithOptions renames `<scope>` to `.removing-<scope>` and
// removes it only after the tombstone transaction commits; a crash between those
// steps otherwise strands the data forever.
//
// A `.removing-<scope>` with a matching installed entry means the crash happened
// before the commit, so the rename is rolled back when the live directory is
// absent. A `.removing-<scope>` with no installed entry means the commit landed,
// so the staged directory is leftover data and is removed. Entries that are
// neither a real directory nor reachable (symlink) are dropped without being
// followed.
func (m *Manager) recoverStagedBlobDirs() {
	if m.dataRoot == nil {
		return
	}
	dataRoot, err := m.openPluginDataRoot(false)
	if err != nil || dataRoot == nil {
		return
	}
	defer dataRoot.Close()
	dir, readErr := dataRoot.Open(".")
	if readErr != nil {
		return
	}
	entries, err := dir.ReadDir(-1)
	_ = dir.Close()
	if err != nil {
		return
	}
	m.mu.Lock()
	installed := make(map[string]*entry, len(m.entries))
	for id, item := range m.entries {
		installed[blobScopeDirName(item.source, id)] = item
	}
	m.mu.Unlock()
	for _, ent := range entries {
		name := ent.Name()
		if !strings.HasPrefix(name, ".removing-") || name == ".removing-" {
			continue
		}
		scopeName := strings.TrimPrefix(name, ".removing-")
		info, lstatErr := dataRoot.Lstat(name)
		if lstatErr != nil || info.Mode()&os.ModeSymlink != 0 || !info.IsDir() {
			// A symlinked or unreadable leftover is removed, never followed.
			_ = dataRoot.RemoveAll(name)
			continue
		}
		item, hasEntry := installed[scopeName]
		if !hasEntry {
			_ = dataRoot.RemoveAll(name)
			continue
		}
		if _, statErr := dataRoot.Lstat(scopeName); errors.Is(statErr, fs.ErrNotExist) {
			_ = m.restorePluginBlobDirRemoval(item.source, item.manifest.ID, name)
			continue
		}
		// Live directory already exists: the recovery ran late. Keep live, drop staged.
		_ = dataRoot.RemoveAll(name)
	}
}

// finishPluginBlobDirRemoval deletes one staged `.removing-<scope>` directory
// through the held plugin-data root. The pending name must be a legal single
// path segment (`.removing-` prefixed, no separators, no `..`), so the removal
// always lands inside plugin-data even if a caller passes a composed path, and
// a same-named file in the process working directory is never touched.
func (m *Manager) finishPluginBlobDirRemoval(pendingName string) error {
	if pendingName == "" {
		return nil
	}
	if !strings.HasPrefix(pendingName, ".removing-") || strings.ContainsAny(pendingName, `/\`) || pendingName == ".." || filepath.Clean(pendingName) != pendingName || path.Base(pendingName) != pendingName {
		return fmt.Errorf("非法的插件数据暂存目录名 %q", pendingName)
	}
	if strings.Contains(pendingName, "..") {
		return fmt.Errorf("非法的插件数据暂存目录名 %q", pendingName)
	}
	dataRoot, err := m.openPluginDataRoot(false)
	if err != nil {
		return err
	}
	if dataRoot == nil {
		return nil
	}
	defer dataRoot.Close()
	return dataRoot.RemoveAll(pendingName)
}

func normalizeBlobMIME(raw string) (string, error) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return "", apiError(http.StatusBadRequest, "PLUGIN_BLOB_TYPE", "缺少或不支持的 MIME 类型")
	}
	mediaType, _, err := mime.ParseMediaType(raw)
	if err != nil {
		return "", apiError(http.StatusBadRequest, "PLUGIN_BLOB_TYPE", "MIME 类型格式无效")
	}
	mediaType = strings.ToLower(strings.TrimSpace(mediaType))
	if !allowedBlobMIMEs[mediaType] {
		return "", apiError(http.StatusBadRequest, "PLUGIN_BLOB_TYPE", "不允许的 MIME 类型："+mediaType)
	}
	return mediaType, nil
}

// webmVideoCodecIDs are Matroska CodecID values that identify a video track.
// Their EBML string element bytes appear in the header or the Tracks element;
// byte-level scanning is deliberate because a full EBML walk is not needed to
// answer "is this audio?" — a video codec ID anywhere in the container is
// disqualifying for an audio/* blob.
var webmVideoCodecIDs = [][]byte{
	[]byte("V_VP8"), []byte("V_VP9"), []byte("V_AV1"),
	[]byte("V_MPEG"), []byte("V_MS/VFW"), []byte("V_THEORA"),
	[]byte("V_REAL"), []byte("V_UNCOMPRESSED"), []byte("V_PRORES"),
}

// ebmlVINTInfo decodes one EBML VINT at data[off]:
//   - prefix: how many bytes the marker consumes (1..8)
//   - value: the data bits carried by the whole VINT
//
// The prefix length is the position of the first set bit in the first byte
// (0x80 = 1 byte, 0x40 = 2, 0x20 = 3, ...); 0x00 opens no VINT, and an
// unknown-length marker (all data bits set) is rejected: a bounded walk cannot
// follow it. The value is only decoded when all prefix bytes are present.
func ebmlVINTInfo(data []byte, off int) (prefix, value int, ok bool) {
	if off >= len(data) {
		return 0, 0, false
	}
	b0 := data[off]
	if b0 == 0x00 {
		return 0, 0, false
	}
	prefix = 1
	for mask := byte(0x80); mask != 0 && b0&mask == 0; mask >>= 1 {
		prefix++
	}
	if prefix > 8 {
		return 0, 0, false
	}
	if prefix == 1 && b0 == 0xff {
		return 0, 0, false
	}
	if off+prefix > len(data) {
		return 0, 0, false
	}
	value = int(b0 & ((1 << uint(8-prefix)) - 1))
	for i := 1; i < prefix; i++ {
		value = value<<8 | int(data[off+i])
	}
	return prefix, value, true
}

// ebmlElementSizeAt reads an element size field at data[off] as a proper VINT,
// with one tolerated shorthand: hand-built captures write small sizes as a raw
// value with no marker bit. Real muxers never do that, but the reader must not
// choke on them either.
func ebmlElementSizeAt(data []byte, off int) (prefix, value int, ok bool) {
	if prefix, value, ok := ebmlVINTInfo(data, off); ok {
		return prefix, value, true
	}
	if off < len(data) && data[off] > 0 && data[off] < 0x80 {
		return 1, int(data[off]), true
	}
	return 0, 0, false
}

// ebmlElementID decodes one EBML Element ID at data[off] per the EBML grammar:
// the position of the first set bit in the first byte (values VINT) fixes the
// ID's byte width 1..4, and the marker bit itself stays part of the ID —
// 0xEC is the 1-byte Void element, 0x4282 the 2-byte DocType, 0x1A45DFA3 the
// 4-byte EBML header. A first byte without the marker bit (0x00) opens no ID.
func ebmlElementID(data []byte, off int) (id uint32, width int, ok bool) {
	if off >= len(data) {
		return 0, 0, false
	}
	b0 := data[off]
	if b0 == 0x00 {
		// No marker bit: this byte cannot open an element ID.
		return 0, 0, false
	}
	width = 1
	for mask := byte(0x80); mask > 0x10 && b0&mask == 0; mask >>= 1 {
		width++
	}
	// A first byte below 0x10 carries no legal ID marker for a 1..4 byte
	// element; such a byte cannot open an element here.
	if b0 < 0x10 || off+width > len(data) {
		return 0, 0, false
	}
	id = uint32(b0)
	for i := 1; i < width; i++ {
		id = id<<8 | uint32(data[off+i])
	}
	return id, width, true
}

// ebmlDocType parses the EBML header (0x1a 0x45 0xdf 0xa3) and walks the
// elements inside its declared bounds to find the DocType element (0x42 0x82),
// returning its string value with any trailing NUL padding removed. A missing
// or unreadable DocType is reported as empty.
//
// Elements are decoded through ebmlElementID, so any legal 1-4 byte element ID
// (Void included) with a bounded VINT size is skipped correctly instead of
// being guessed past. The header's own size VINT is consumed only when the
// walk without it would not start on the DocType element: a real header
// declares its body length right after the magic, but hand-built captures
// often put the DocType element there directly, and misreading a `42 82`
// element ID as a size VINT would swallow it.
func ebmlDocType(data []byte) string {
	if len(data) < 4 || !bytes.Equal(data[:4], []byte{0x1a, 0x45, 0xdf, 0xa3}) {
		return ""
	}
	offset := 4
	end := len(data)
	// A header-size VINT follows the magic unless the next bytes already are
	// the DocType element ID.
	if !(offset+2 <= len(data) && data[offset] == 0x42 && data[offset+1] == 0x82) {
		if offset < len(data) {
			if prefix, value, ok := ebmlVINTInfo(data, offset); ok {
				next := offset + prefix
				if next+value <= len(data) {
					offset = next
					end = offset + value
				}
			}
		}
	}
	return ebmlDocTypeWithin(data, offset, end)
}

// ebmlDocTypeWithin walks EBML elements between offset and end looking for the
// DocType element. Every element is decoded through ebmlElementID + a bounded
// VINT size, so Void or any other legal sub-element is stepped over exactly;
// an unparseable ID or size, or a size crossing the header boundary, stops the
// walk rather than guessing.
func ebmlDocTypeWithin(data []byte, offset, end int) string {
	const docTypeElementID = uint32(0x4282)
	for offset < end {
		id, idWidth, ok := ebmlElementID(data, offset)
		if !ok {
			return ""
		}
		afterID := offset + idWidth
		prefix, value, sizeOK := ebmlElementSizeAt(data, afterID)
		if !sizeOK {
			return ""
		}
		valueStart := afterID + prefix
		valueEnd := valueStart + value
		if valueEnd > end || valueEnd > len(data) {
			return ""
		}
		if id == docTypeElementID {
			if value == 0 {
				return ""
			}
			return string(bytes.TrimRight(data[valueStart:valueEnd], "\x00"))
		}
		offset = valueEnd
	}
	return ""
}

func containsAnyBytes(data []byte, needles [][]byte) bool {
	for _, needle := range needles {
		if bytes.Contains(data, needle) {
			return true
		}
	}
	return false
}

// isoBMFFBoxInfo walks the top-level boxes of an ISO BMFF stream and reports the
// ftyp major/compatible brands plus whether any hdlr handler type names video or
// sound. The moov body, each trak and each mdia are walked as real box lists —
// never scanned byte-wise — and every 32-bit or 64-bit size is validated against
// the buffer before a slice is taken, so a hostile header cannot panic the walk.
// valid reports whether the whole walk completed without meeting a truncated
// box, an illegal size (< 8, past the parent boundary, malformed size==1
// 64-bit header) or the box budget; callers that need structural certainty
// must demand valid.
func isoBMFFBoxInfo(data []byte) (major string, compatible []string, hasVideo, hasSound bool, ftypFound, valid bool) {
	const maxBoxes = 4096
	boxes := 0
	offset := 0
	valid = true
	for offset+8 <= len(data) {
		if boxes >= maxBoxes {
			valid = false
			return major, compatible, hasVideo, hasSound, ftypFound, valid
		}
		boxes++
		size := int(uint32(data[offset])<<24 | uint32(data[offset+1])<<16 | uint32(data[offset+2])<<8 | uint32(data[offset+3]))
		boxType := string(data[offset+4 : offset+8])
		bodyStart := offset + 8
		boxEnd := 0
		switch {
		case size == 1:
			// 64-bit size follows the type; it must be present, sane and inside
			// the buffer before the box body can be read at all.
			if offset+16 > len(data) {
				valid = false
				return major, compatible, hasVideo, hasSound, ftypFound, valid
			}
			extSize := binary.BigEndian.Uint64(data[offset+8 : offset+16])
			bodyStart = offset + 16
			if extSize < 16 || extSize > uint64(len(data)-offset) {
				valid = false
				return major, compatible, hasVideo, hasSound, ftypFound, valid
			}
			boxEnd = offset + int(extSize)
		case size == 0:
			boxEnd = len(data)
		default:
			if size < 8 || offset+size > len(data) {
				valid = false
				return major, compatible, hasVideo, hasSound, ftypFound, valid
			}
			boxEnd = offset + size
		}
		if bodyStart > boxEnd {
			valid = false
			return major, compatible, hasVideo, hasSound, ftypFound, valid
		}
		body := data[bodyStart:boxEnd]
		if boxType == "ftyp" {
			ftypFound = true
			if len(body) >= 4 {
				major = string(body[:4])
			}
			for brand := 4; brand+4 <= len(body); brand += 4 {
				compatible = append(compatible, string(body[brand:brand+4]))
			}
		}
		if boxType == "moov" {
			if moovValid := isoBMFFMoovInfo(body, maxBoxes, &hasVideo, &hasSound); !moovValid {
				valid = false
				return major, compatible, hasVideo, hasSound, ftypFound, valid
			}
		}
		offset = boxEnd
	}
	// Bytes left over after the last complete box are a truncation.
	if offset != len(data) {
		valid = false
	}
	return major, compatible, hasVideo, hasSound, ftypFound, valid
}

// isoBMFFBoxBounds resolves one box header inside body at offset. It returns
// the body range of the box and whether the header is well-formed at all.
func isoBMFFBoxBounds(body []byte, offset int) (boxType string, bodyStart, boxEnd int, ok bool) {
	if offset+8 > len(body) {
		return "", 0, 0, false
	}
	size := int(uint32(body[offset])<<24 | uint32(body[offset+1])<<16 | uint32(body[offset+2])<<8 | uint32(body[offset+3]))
	boxType = string(body[offset+4 : offset+8])
	bodyStart = offset + 8
	switch {
	case size == 1:
		if offset+16 > len(body) {
			return "", 0, 0, false
		}
		extSize := binary.BigEndian.Uint64(body[offset+8 : offset+16])
		bodyStart = offset + 16
		if extSize < 16 || extSize > uint64(len(body)-offset) {
			return "", 0, 0, false
		}
		boxEnd = offset + int(extSize)
	case size == 0:
		boxEnd = len(body)
	default:
		if size < 8 || offset+size > len(body) {
			return "", 0, 0, false
		}
		boxEnd = offset + size
	}
	if bodyStart > boxEnd {
		return "", 0, 0, false
	}
	return boxType, bodyStart, boxEnd, true
}

// isoBMFFMoovInfo walks moov -> trak -> mdia -> hdlr as nested box lists and
// records the handler types. hdlr boxes appear under trak both directly (some
// muxers) and through mdia, so the descent treats trak and mdia as nesting
// containers and reads the first hdlr it meets on each branch. A bounded box
// count keeps a hostile nesting from looping forever. The returned bool
// reports whether the whole descent finished without a truncated box, an
// illegal size, a box crossing the parent boundary or the box budget being
// exhausted.
func isoBMFFMoovInfo(moovBody []byte, maxBoxes int, hasVideo, hasSound *bool) bool {
	const handlerVide = "vide"
	const handlerSoun = "soun"
	moovOffset := 0
	for boxes := 0; moovOffset+8 <= len(moovBody); boxes++ {
		if boxes >= maxBoxes {
			return false
		}
		innerType, innerBodyStart, innerBoxEnd, ok := isoBMFFBoxBounds(moovBody, moovOffset)
		if !ok {
			return false
		}
		if innerType == "trak" {
			if trakValid := isoBMFFTrakInfo(moovBody[innerBodyStart:innerBoxEnd], maxBoxes, handlerVide, handlerSoun, hasVideo, hasSound); !trakValid {
				return false
			}
		}
		moovOffset = innerBoxEnd
	}
	return moovOffset == len(moovBody)
}

// isoBMFFTrakInfo descends one trak. An hdlr directly under it records the
// handler but does not end the walk: a standard AAC MP4 carries `mdia` with
// siblings after (or before) the handler box, so every remaining sibling is
// still walked and still held to the same bounds. The returned bool reports
// whether the descent stayed inside every declared boundary.
func isoBMFFTrakInfo(trak []byte, maxBoxes int, handlerVide, handlerSoun string, hasVideo, hasSound *bool) bool {
	trakOffset := 0
	for boxes := 0; trakOffset+8 <= len(trak); boxes++ {
		if boxes >= maxBoxes {
			return false
		}
		boxType, bodyStart, boxEnd, ok := isoBMFFBoxBounds(trak, trakOffset)
		if !ok {
			return false
		}
		switch boxType {
		case "hdlr":
			isoBMFFRecordHandler(trak[bodyStart:boxEnd], handlerVide, handlerSoun, hasVideo, hasSound)
		case "mdia":
			if mdiaValid := isoBMFFMdiaInfo(trak[bodyStart:boxEnd], maxBoxes, handlerVide, handlerSoun, hasVideo, hasSound); !mdiaValid {
				return false
			}
		}
		trakOffset = boxEnd
	}
	return trakOffset == len(trak)
}

// isoBMFFMdiaInfo walks one mdia container: `hdlr` records the handler and the
// walk continues over the remaining children (`mdhd`, `minf`, …) so a standard
// FFmpeg AAC layout — hdlr followed by minf — validates instead of failing.
func isoBMFFMdiaInfo(mdia []byte, maxBoxes int, handlerVide, handlerSoun string, hasVideo, hasSound *bool) bool {
	mdiaOffset := 0
	for boxes := 0; mdiaOffset+8 <= len(mdia); boxes++ {
		if boxes >= maxBoxes {
			return false
		}
		boxType, bodyStart, boxEnd, ok := isoBMFFBoxBounds(mdia, mdiaOffset)
		if !ok {
			return false
		}
		if boxType == "hdlr" {
			isoBMFFRecordHandler(mdia[bodyStart:boxEnd], handlerVide, handlerSoun, hasVideo, hasSound)
		}
		mdiaOffset = boxEnd
	}
	return mdiaOffset == len(mdia)
}

// isoBMFFRecordHandler reads one hdlr body and records its handler type. The
// body is version/flags (4) + pre_defined (4) + handler_type (4).
func isoBMFFRecordHandler(handler []byte, handlerVide, handlerSoun string, hasVideo, hasSound *bool) {
	if len(handler) < 12 {
		return
	}
	switch string(handler[8:12]) {
	case handlerVide:
		*hasVideo = true
	case handlerSoun:
		*hasSound = true
	}
}

func isAudioBrand(brand string) bool {
	switch brand {
	case "M4A ", "M4B ", "M4P ", "M4A\x00":
		return true
	}
	return false
}

func isGenericMP4Brand(brand string) bool {
	switch brand {
	case "isom", "mp41", "mp42", "iso2":
		return true
	}
	return false
}

func matchesDeclaredBlobSignature(contentType string, data []byte) bool {
	switch contentType {
	case "image/png":
		return len(data) >= 8 && bytes.Equal(data[:8], []byte{0x89, 'P', 'N', 'G', '\r', '\n', 0x1a, '\n'})
	case "image/jpeg":
		return len(data) >= 3 && data[0] == 0xff && data[1] == 0xd8 && data[2] == 0xff
	case "image/webp":
		return len(data) >= 12 && string(data[:4]) == "RIFF" && string(data[8:12]) == "WEBP"
	case "image/gif":
		return len(data) >= 6 && (string(data[:6]) == "GIF87a" || string(data[:6]) == "GIF89a")
	case "audio/wav":
		return len(data) >= 12 && string(data[:4]) == "RIFF" && string(data[8:12]) == "WAVE"
	case "audio/ogg":
		return len(data) >= 4 && string(data[:4]) == "OggS"
	case "audio/webm":
		// A WebM audio file must be an EBML container that declares itself as
		// webm and carries no video codec. A generic Matroska video file or a
		// bare EBML magic without a DocType must not pass.
		if len(data) < 4 || !bytes.Equal(data[:4], []byte{0x1a, 0x45, 0xdf, 0xa3}) {
			return false
		}
		if doctype := ebmlDocType(data[:min(len(data), 4096)]); doctype != "webm" {
			return false
		}
		if containsAnyBytes(data, webmVideoCodecIDs) {
			return false
		}
		return true
	case "audio/mp4":
		// An audio MP4 must be a structurally valid ISO BMFF whose ftyp brands
		// identify an audio file, and whose track handlers never name video.
		// The whole payload is walked — a moov past the first megabyte of mdat
		// is just as real as one at the front, and a video MP4 that hides its
		// moov behind a large mdat must still be rejected. A truncated trak, an
		// illegal box size or a box list over budget marks the file invalid and
		// it is refused outright instead of being judged from partial state.
		if len(data) < 16 || string(data[4:8]) != "ftyp" {
			return false
		}
		major, compatible, hasVideo, hasSound, ftypFound, valid := isoBMFFBoxInfo(data)
		if !valid || !ftypFound {
			return false
		}
		audioBranded := isAudioBrand(major)
		if !audioBranded {
			for _, brand := range compatible {
				if isAudioBrand(brand) {
					audioBranded = true
					break
				}
			}
		}
		genericBranded := isGenericMP4Brand(major)
		if !genericBranded {
			for _, brand := range compatible {
				if isGenericMP4Brand(brand) {
					genericBranded = true
					break
				}
			}
		}
		if hasVideo {
			return false
		}
		if !hasSound {
			// No sound handler anywhere means no audio track: an audio-branded
			// container alone is not proof of audio content.
			return false
		}
		if audioBranded {
			return true
		}
		// A generic brand is only acceptable when the sound handler above
		// proves this is audio-only.
		return genericBranded
	case "audio/mpeg":
		if len(data) >= 3 && string(data[:3]) == "ID3" {
			return true
		}
		return len(data) >= 2 && data[0] == 0xff && (data[1]&0xe0) == 0xe0
	case "application/json":
		return len(data) > 0 && json.Valid(data)
	case "application/octet-stream":
		return true
	default:
		return false
	}
}

func validateBlobPayloadContent(contentType string, data []byte) error {
	if len(data) > blobMaxFileBytes {
		return apiError(http.StatusRequestEntityTooLarge, "PLUGIN_BLOB_LIMIT", fmt.Sprintf("单个文件不能超过 %d 字节", blobMaxFileBytes))
	}
	if len(data) == 0 {
		if contentType == "application/octet-stream" {
			return nil
		}
		return apiError(http.StatusBadRequest, "PLUGIN_BLOB_INVALID", "文件内容为空，与声明的 MIME 类型 "+contentType+" 不一致")
	}
	if contentType == "application/json" && !json.Valid(data) {
		return apiError(http.StatusBadRequest, "PLUGIN_BLOB_INVALID", "JSON 文件内容格式无效")
	}
	sample := data
	if len(sample) > 512 {
		sample = sample[:512]
	}
	sniffed := strings.ToLower(http.DetectContentType(sample))
	if media, _, err := mime.ParseMediaType(sniffed); err == nil {
		sniffed = media
	}
	switch sniffed {
	case "text/html", "text/xml", "application/xml", "application/xhtml+xml", "image/svg+xml", "text/javascript", "application/javascript":
		return apiError(http.StatusBadRequest, "PLUGIN_BLOB_TYPE", "文件内容被识别为不安全的脚本或标记文档，已拒绝存储")
	}
	trimmed := bytes.TrimLeft(sample, " \t\r\n\ufeff")
	lower := strings.ToLower(string(trimmed))
	for _, prefix := range []string{"<svg", "<!doctype html", "<html", "<script", "<?xml", "<iframe"} {
		if strings.HasPrefix(lower, prefix) {
			return apiError(http.StatusBadRequest, "PLUGIN_BLOB_TYPE", "文件内容包含不允许的 HTML/XML/SVG 标记，已拒绝存储")
		}
	}
	if !matchesDeclaredBlobSignature(contentType, data) {
		return apiError(http.StatusBadRequest, "PLUGIN_BLOB_TYPE", "文件内容签名与声明的 MIME 类型 "+contentType+" 不匹配")
	}
	return nil
}

func validateBlobName(name string) (string, error) {
	name = strings.TrimSpace(name)
	if name == "" || len(name) > blobNameLimit {
		return "", apiError(http.StatusBadRequest, "PLUGIN_BLOB_NAME", fmt.Sprintf("文件名必须为 1–%d 个字符", blobNameLimit))
	}
	if strings.ContainsAny(name, "\\\x00") || strings.HasPrefix(name, "/") {
		return "", apiError(http.StatusBadRequest, "PLUGIN_BLOB_NAME", "文件名不能包含反斜杠、空字节或前导斜杠")
	}
	for _, r := range name {
		if r < 0x20 || r == 0x7f {
			return "", apiError(http.StatusBadRequest, "PLUGIN_BLOB_NAME", "文件名不能包含控制字符")
		}
	}
	cleaned := path.Clean(name)
	if cleaned == "." || cleaned == ".." || strings.HasPrefix(cleaned, "../") || strings.Contains(cleaned, "/../") {
		return "", apiError(http.StatusBadRequest, "PLUGIN_BLOB_NAME", "文件名不能包含路径穿越段")
	}
	return cleaned, nil
}

func validateBlobID(id string) (string, error) {
	id = strings.TrimSpace(id)
	if !blobIDPattern.MatchString(id) {
		return "", apiError(http.StatusBadRequest, "PLUGIN_BLOB_ID", "Blob ID 无效")
	}
	return id, nil
}

func newBlobID() (string, error) {
	var raw [16]byte
	if _, err := rand.Read(raw[:]); err != nil {
		return "", err
	}
	return hex.EncodeToString(raw[:]), nil
}

func readBlobIndexLocked(root *os.Root) (pluginBlobIndex, error) {
	idx := pluginBlobIndex{Version: 1, Items: []PluginBlobMeta{}}
	if root == nil {
		return idx, nil
	}
	info, err := root.Lstat("index.json")
	if errors.Is(err, fs.ErrNotExist) {
		return idx, nil
	}
	if err != nil {
		return idx, err
	}
	if info.Mode()&os.ModeSymlink != 0 || !info.Mode().IsRegular() {
		return idx, errors.New("blob index is not a regular file")
	}
	data, err := root.ReadFile("index.json")
	if err != nil {
		return idx, err
	}
	if len(bytes.TrimSpace(data)) == 0 {
		return idx, nil
	}
	if err := json.Unmarshal(data, &idx); err != nil {
		return idx, err
	}
	if idx.Items == nil {
		idx.Items = []PluginBlobMeta{}
	}
	return idx, nil
}

func writeBlobIndexAtomicLocked(root *os.Root, idx pluginBlobIndex) error {
	idx.Version = 1
	if idx.Items == nil {
		idx.Items = []PluginBlobMeta{}
	}
	encoded, err := json.MarshalIndent(idx, "", "  ")
	if err != nil {
		return err
	}
	encoded = append(encoded, '\n')
	var rnd [8]byte
	_, _ = rand.Read(rnd[:])
	tmpName := ".index-" + hex.EncodeToString(rnd[:]) + ".tmp"
	f, err := root.OpenFile(tmpName, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o600)
	if err != nil {
		return err
	}
	cleanup := true
	defer func() {
		if cleanup {
			_ = root.Remove(tmpName)
		}
	}()
	if _, err := f.Write(encoded); err != nil {
		_ = f.Close()
		return err
	}
	if err := f.Sync(); err != nil {
		_ = f.Close()
		return err
	}
	if err := f.Close(); err != nil {
		return err
	}
	if err := root.Rename(tmpName, "index.json"); err != nil {
		return err
	}
	cleanup = false
	return nil
}

func writeBlobFileAtomicLocked(root *os.Root, id string, data []byte) error {
	fileName := id + ".bin"
	var rnd [8]byte
	_, _ = rand.Read(rnd[:])
	tmpName := ".blob-" + hex.EncodeToString(rnd[:]) + ".tmp"
	f, err := root.OpenFile(tmpName, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o600)
	if err != nil {
		return err
	}
	cleanup := true
	defer func() {
		if cleanup {
			_ = root.Remove(tmpName)
		}
	}()
	if _, err := f.Write(data); err != nil {
		_ = f.Close()
		return err
	}
	if err := f.Sync(); err != nil {
		_ = f.Close()
		return err
	}
	if err := f.Close(); err != nil {
		return err
	}
	if err := root.Rename(tmpName, fileName); err != nil {
		return err
	}
	cleanup = false
	return nil
}

func blobIndexTotalBytes(idx pluginBlobIndex) int64 {
	var total int64
	for _, it := range idx.Items {
		total += it.Size
	}
	return total
}

func decodeBase64Limited(encoded string, maxBytes int) ([]byte, error) {
	encoded = strings.TrimSpace(encoded)
	if encoded == "" {
		return []byte{}, nil
	}
	// Quick upper-bound check before allocating full buffer.
	maxEncoded := ((maxBytes+2)/3)*4 + 16
	if len(encoded) > maxEncoded {
		return nil, apiError(http.StatusRequestEntityTooLarge, "PLUGIN_BLOB_LIMIT", fmt.Sprintf("编码内容超过上限（最大 %d 字节）", maxBytes))
	}
	raw, err := base64.StdEncoding.DecodeString(encoded)
	if err != nil {
		return nil, apiError(http.StatusBadRequest, "PLUGIN_BLOB_INVALID", "dataBase64 编码无效")
	}
	if len(raw) > maxBytes {
		return nil, apiError(http.StatusRequestEntityTooLarge, "PLUGIN_BLOB_LIMIT", fmt.Sprintf("解码内容超过上限（最大 %d 字节）", maxBytes))
	}
	return raw, nil
}

func (m *Manager) putPluginBlob(ctx context.Context, item entry, token, rawName, rawContentType string, data []byte) (PluginBlobMeta, error) {
	_ = ctx
	name, err := validateBlobName(rawName)
	if err != nil {
		return PluginBlobMeta{}, err
	}
	contentType, err := normalizeBlobMIME(rawContentType)
	if err != nil {
		return PluginBlobMeta{}, err
	}
	if err := validateBlobPayloadContent(contentType, data); err != nil {
		return PluginBlobMeta{}, err
	}

	m.dataMu.RLock()
	defer m.dataMu.RUnlock()
	if err := m.ensureActiveWrite(item.manifest.ID, token, item.source, ""); err != nil {
		return PluginBlobMeta{}, err
	}

	m.blobMu.Lock()
	defer m.blobMu.Unlock()

	root, err := m.openPluginBlobsRoot(item.source, item.manifest.ID, true)
	if err != nil {
		return PluginBlobMeta{}, err
	}
	defer root.Close()

	idx, err := readBlobIndexLocked(root)
	if err != nil {
		return PluginBlobMeta{}, apiError(http.StatusInternalServerError, "PLUGIN_STORAGE_FAILED", "无法读取插件文件索引")
	}
	if len(idx.Items) >= blobMaxCount {
		return PluginBlobMeta{}, apiError(http.StatusRequestEntityTooLarge, "PLUGIN_BLOB_QUOTA", fmt.Sprintf("插件文件数量已达上限（%d）", blobMaxCount))
	}
	if blobIndexTotalBytes(idx)+int64(len(data)) > blobMaxPluginBytes {
		return PluginBlobMeta{}, apiError(http.StatusRequestEntityTooLarge, "PLUGIN_BLOB_QUOTA", fmt.Sprintf("插件文件总存储已超出配额（%d MiB）", blobMaxPluginBytes>>20))
	}

	blobID, err := newBlobID()
	if err != nil {
		return PluginBlobMeta{}, apiError(http.StatusInternalServerError, "PLUGIN_STORAGE_FAILED", "无法生成文件标识")
	}
	if err := writeBlobFileAtomicLocked(root, blobID, data); err != nil {
		return PluginBlobMeta{}, apiError(http.StatusInternalServerError, "PLUGIN_STORAGE_FAILED", "无法写入插件文件")
	}
	sum := sha256.Sum256(data)
	meta := PluginBlobMeta{
		ID:          blobID,
		Name:        name,
		ContentType: contentType,
		Size:        int64(len(data)),
		SHA256:      hex.EncodeToString(sum[:]),
		CreatedAt:   m.now().UTC().Format("2006-01-02T15:04:05Z07:00"),
	}
	idx.Items = append(idx.Items, meta)
	if err := writeBlobIndexAtomicLocked(root, idx); err != nil {
		_ = root.Remove(blobID + ".bin")
		return PluginBlobMeta{}, apiError(http.StatusInternalServerError, "PLUGIN_STORAGE_FAILED", "无法更新插件文件索引")
	}
	return meta, nil
}

func (m *Manager) blobStorage(ctx context.Context, item entry, token, action string, r *http.Request, params json.RawMessage) (any, error) {
	id := item.manifest.ID
	switch action {
	case "storage.blob.put":
		var input struct {
			Name        string `json:"name"`
			ContentType string `json:"contentType"`
			DataBase64  string `json:"dataBase64"`
		}
		if err := decodeInto(ctx, r, params, &input); err != nil {
			return nil, err
		}
		data, err := decodeBase64Limited(input.DataBase64, blobMaxFileBytes)
		if err != nil {
			return nil, err
		}
		return m.putPluginBlob(ctx, item, token, input.Name, input.ContentType, data)

	case "storage.blob.get":
		var input struct {
			ID string `json:"id"`
		}
		if err := decodeInto(ctx, r, params, &input); err != nil {
			return nil, err
		}
		blobID, err := validateBlobID(input.ID)
		if err != nil {
			return nil, err
		}
		m.dataMu.RLock()
		defer m.dataMu.RUnlock()
		if err := m.ensureActiveWrite(id, token, item.source, ""); err != nil {
			return nil, err
		}
		m.blobMu.Lock()
		defer m.blobMu.Unlock()

		root, err := m.openPluginBlobsRoot(item.source, id, false)
		if err != nil {
			return nil, err
		}
		if root == nil {
			return nil, apiError(http.StatusNotFound, "PLUGIN_BLOB_NOT_FOUND", "文件不存在")
		}
		defer root.Close()
		idx, err := readBlobIndexLocked(root)
		if err != nil {
			return nil, apiError(http.StatusInternalServerError, "PLUGIN_STORAGE_FAILED", "无法读取插件文件索引")
		}
		var found *PluginBlobMeta
		for i := range idx.Items {
			if idx.Items[i].ID == blobID {
				found = &idx.Items[i]
				break
			}
		}
		if found == nil {
			return nil, apiError(http.StatusNotFound, "PLUGIN_BLOB_NOT_FOUND", "文件不存在")
		}
		fileName := blobID + ".bin"
		info, err := root.Lstat(fileName)
		if err != nil || info.Mode()&os.ModeSymlink != 0 || !info.Mode().IsRegular() {
			return nil, apiError(http.StatusNotFound, "PLUGIN_BLOB_NOT_FOUND", "文件不存在或已损坏")
		}
		if info.Size() > blobMaxFileBytes {
			return nil, apiError(http.StatusRequestEntityTooLarge, "PLUGIN_BLOB_LIMIT", "文件超过大小上限")
		}
		raw, err := root.ReadFile(fileName)
		if err != nil {
			return nil, apiError(http.StatusInternalServerError, "PLUGIN_STORAGE_FAILED", "无法读取文件内容")
		}
		return map[string]any{
			"id":          found.ID,
			"name":        found.Name,
			"contentType": found.ContentType,
			"size":        found.Size,
			"sha256":      found.SHA256,
			"createdAt":   found.CreatedAt,
			"dataBase64":  base64.StdEncoding.EncodeToString(raw),
		}, nil

	case "storage.blob.delete":
		var input struct {
			ID string `json:"id"`
		}
		if err := decodeInto(ctx, r, params, &input); err != nil {
			return nil, err
		}
		blobID, err := validateBlobID(input.ID)
		if err != nil {
			return nil, err
		}
		m.dataMu.RLock()
		defer m.dataMu.RUnlock()
		if err := m.ensureActiveWrite(id, token, item.source, ""); err != nil {
			return nil, err
		}
		m.blobMu.Lock()
		defer m.blobMu.Unlock()

		root, err := m.openPluginBlobsRoot(item.source, id, false)
		if err != nil {
			return nil, err
		}
		if root == nil {
			return map[string]any{"deleted": false}, nil
		}
		defer root.Close()
		idx, err := readBlobIndexLocked(root)
		if err != nil {
			return nil, apiError(http.StatusInternalServerError, "PLUGIN_STORAGE_FAILED", "无法读取插件文件索引")
		}
		kept := make([]PluginBlobMeta, 0, len(idx.Items))
		removed := false
		for _, it := range idx.Items {
			if it.ID == blobID {
				removed = true
				continue
			}
			kept = append(kept, it)
		}
		if !removed {
			return map[string]any{"deleted": false}, nil
		}
		idx.Items = kept
		if err := writeBlobIndexAtomicLocked(root, idx); err != nil {
			return nil, apiError(http.StatusInternalServerError, "PLUGIN_STORAGE_FAILED", "无法更新插件文件索引")
		}
		_ = root.Remove(blobID + ".bin")
		return map[string]any{"deleted": true}, nil

	case "storage.blob.list":
		var input struct {
			Prefix string `json:"prefix"`
		}
		if err := decodeInto(ctx, r, params, &input); err != nil {
			return nil, err
		}
		prefix := strings.TrimSpace(input.Prefix)
		m.dataMu.RLock()
		defer m.dataMu.RUnlock()
		if err := m.ensureActiveWrite(id, token, item.source, ""); err != nil {
			return nil, err
		}
		m.blobMu.Lock()
		defer m.blobMu.Unlock()

		root, err := m.openPluginBlobsRoot(item.source, id, false)
		if err != nil {
			return nil, err
		}
		if root != nil {
			defer root.Close()
		}
		idx, err := readBlobIndexLocked(root)
		if err != nil {
			return nil, apiError(http.StatusInternalServerError, "PLUGIN_STORAGE_FAILED", "无法读取插件文件索引")
		}
		totalBytes := blobIndexTotalBytes(idx)
		items := make([]PluginBlobMeta, 0, len(idx.Items))
		for _, it := range idx.Items {
			if prefix != "" && !strings.HasPrefix(it.Name, prefix) {
				continue
			}
			items = append(items, it)
		}
		sort.Slice(items, func(i, j int) bool {
			if items[i].Name != items[j].Name {
				return items[i].Name < items[j].Name
			}
			return items[i].ID < items[j].ID
		})
		return map[string]any{
			"items":      items,
			"totalBytes": totalBytes,
			"quotaBytes": int64(blobMaxPluginBytes),
			"maxCount":   blobMaxCount,
		}, nil

	case "storage.blob.importZip":
		var input struct {
			DataBase64 string `json:"dataBase64"`
			Prefix     string `json:"prefix"`
		}
		if err := decodeInto(ctx, r, params, &input); err != nil {
			return nil, err
		}
		prefix := strings.TrimSpace(input.Prefix)
		if prefix != "" {
			cleanPrefix, err := validateBlobName(strings.TrimSuffix(prefix, "/"))
			if err != nil {
				return nil, err
			}
			prefix = cleanPrefix + "/"
		}
		rawZip, err := decodeBase64Limited(input.DataBase64, blobImportZipMaxBytes)
		if err != nil {
			return nil, err
		}
		return m.importPluginBlobZip(item, token, rawZip, prefix)
	}
	return nil, apiError(http.StatusBadRequest, "PLUGIN_ACTION_UNKNOWN", "未知的文件存储动作")
}

type stagedZipBlob struct {
	name        string
	contentType string
	data        []byte
}

func (m *Manager) importPluginBlobZip(item entry, token string, rawZip []byte, prefix string) (any, error) {
	zr, err := zip.NewReader(bytes.NewReader(rawZip), int64(len(rawZip)))
	if err != nil {
		return nil, apiError(http.StatusBadRequest, "PLUGIN_BLOB_ZIP_INVALID", "ZIP 压缩包格式无效")
	}

	var staged []stagedZipBlob
	var totalDecompressed int64
	for _, zf := range zr.File {
		rawName := zf.Name
		if strings.ContainsAny(rawName, "\\\x00") || strings.HasPrefix(rawName, "/") {
			return nil, apiError(http.StatusBadRequest, "PLUGIN_BLOB_ZIP_UNSAFE", "ZIP 包含非法绝对路径或反斜杠："+rawName)
		}
		for _, seg := range strings.Split(rawName, "/") {
			if seg == ".." {
				return nil, apiError(http.StatusBadRequest, "PLUGIN_BLOB_ZIP_UNSAFE", "ZIP 包含路径穿越段："+rawName)
			}
		}
		mode := zf.Mode()
		if mode&os.ModeSymlink != 0 {
			return nil, apiError(http.StatusBadRequest, "PLUGIN_BLOB_ZIP_UNSAFE", "ZIP 包含不允许的符号链接："+rawName)
		}
		if zf.FileInfo().IsDir() {
			continue
		}
		if mode != 0 && !mode.IsRegular() {
			return nil, apiError(http.StatusBadRequest, "PLUGIN_BLOB_ZIP_UNSAFE", "ZIP 包含非普通文件项："+rawName)
		}
		cleanRel := path.Clean(rawName)
		if strings.HasPrefix(cleanRel, "__MACOSX/") || path.Base(cleanRel) == ".DS_Store" {
			continue
		}
		if len(staged) >= blobImportZipMaxFiles {
			return nil, apiError(http.StatusRequestEntityTooLarge, "PLUGIN_BLOB_LIMIT", fmt.Sprintf("ZIP 文件数量超过上限（最多 %d 个）", blobImportZipMaxFiles))
		}
		ext := strings.ToLower(path.Ext(cleanRel))
		contentType, allowed := zipExtToBlobMIME[ext]
		if !allowed {
			return nil, apiError(http.StatusBadRequest, "PLUGIN_BLOB_TYPE", "ZIP 包含不允许的文件类型："+cleanRel)
		}
		fullName, nameErr := validateBlobName(prefix + cleanRel)
		if nameErr != nil {
			return nil, nameErr
		}
		rc, openErr := zf.Open()
		if openErr != nil {
			return nil, apiError(http.StatusBadRequest, "PLUGIN_BLOB_ZIP_INVALID", "无法解压 ZIP 项："+cleanRel)
		}
		remaining := int64(blobImportZipMaxBytes) - totalDecompressed
		limit := int64(blobMaxFileBytes)
		if remaining < limit {
			limit = remaining
		}
		data, readErr := io.ReadAll(io.LimitReader(rc, limit+1))
		_ = rc.Close()
		if readErr != nil {
			return nil, apiError(http.StatusBadRequest, "PLUGIN_BLOB_ZIP_INVALID", "读取 ZIP 项失败："+cleanRel)
		}
		if int64(len(data)) > int64(blobMaxFileBytes) {
			return nil, apiError(http.StatusRequestEntityTooLarge, "PLUGIN_BLOB_LIMIT", "ZIP 单文件解压超过 8 MiB 上限："+cleanRel)
		}
		totalDecompressed += int64(len(data))
		if totalDecompressed > blobImportZipMaxBytes {
			return nil, apiError(http.StatusRequestEntityTooLarge, "PLUGIN_BLOB_LIMIT", "ZIP 解压总大小超过 16 MiB 上限")
		}
		if err := validateBlobPayloadContent(contentType, data); err != nil {
			return nil, err
		}
		staged = append(staged, stagedZipBlob{
			name:        fullName,
			contentType: contentType,
			data:        data,
		})
	}
	if len(staged) == 0 {
		return nil, apiError(http.StatusBadRequest, "PLUGIN_BLOB_ZIP_INVALID", "ZIP 压缩包中没有可导入的有效资源文件")
	}

	m.dataMu.RLock()
	defer m.dataMu.RUnlock()
	if err := m.ensureActiveWrite(item.manifest.ID, token, item.source, ""); err != nil {
		return nil, err
	}
	m.blobMu.Lock()
	defer m.blobMu.Unlock()

	root, err := m.openPluginBlobsRoot(item.source, item.manifest.ID, true)
	if err != nil {
		return nil, err
	}
	defer root.Close()

	idx, err := readBlobIndexLocked(root)
	if err != nil {
		return nil, apiError(http.StatusInternalServerError, "PLUGIN_STORAGE_FAILED", "无法读取插件文件索引")
	}
	if len(idx.Items)+len(staged) > blobMaxCount {
		return nil, apiError(http.StatusRequestEntityTooLarge, "PLUGIN_BLOB_QUOTA", fmt.Sprintf("导入后文件数量将超出上限（%d）", blobMaxCount))
	}
	existingBytes := blobIndexTotalBytes(idx)
	if existingBytes+totalDecompressed > blobMaxPluginBytes {
		return nil, apiError(http.StatusRequestEntityTooLarge, "PLUGIN_BLOB_QUOTA", fmt.Sprintf("导入后总存储将超出配额（%d MiB）", blobMaxPluginBytes>>20))
	}

	nowStr := m.now().UTC().Format("2006-01-02T15:04:05Z07:00")
	created := make([]PluginBlobMeta, 0, len(staged))
	rollbackFiles := func() {
		for _, meta := range created {
			_ = root.Remove(meta.ID + ".bin")
		}
	}
	for _, entry := range staged {
		blobID, idErr := newBlobID()
		if idErr != nil {
			rollbackFiles()
			return nil, apiError(http.StatusInternalServerError, "PLUGIN_STORAGE_FAILED", "无法生成文件标识")
		}
		if wErr := writeBlobFileAtomicLocked(root, blobID, entry.data); wErr != nil {
			rollbackFiles()
			return nil, apiError(http.StatusInternalServerError, "PLUGIN_STORAGE_FAILED", "无法写入解压文件")
		}
		sum := sha256.Sum256(entry.data)
		created = append(created, PluginBlobMeta{
			ID:          blobID,
			Name:        entry.name,
			ContentType: entry.contentType,
			Size:        int64(len(entry.data)),
			SHA256:      hex.EncodeToString(sum[:]),
			CreatedAt:   nowStr,
		})
	}
	idx.Items = append(idx.Items, created...)
	if err := writeBlobIndexAtomicLocked(root, idx); err != nil {
		rollbackFiles()
		return nil, apiError(http.StatusInternalServerError, "PLUGIN_STORAGE_FAILED", "无法更新插件文件索引")
	}
	return map[string]any{
		"items":      created,
		"totalBytes": existingBytes + totalDecompressed,
		"quotaBytes": int64(blobMaxPluginBytes),
	}, nil
}
