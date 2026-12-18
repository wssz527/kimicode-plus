package pluginpackage

import (
	"archive/zip"
	"bytes"
	"fmt"
	"io"
	"os"
	"path"
	"strings"
)

const (
	// These limits mirror the plugin installer's archive bounds.
	MaxArchiveBytes          int64 = 24 << 20
	MaxArchiveFileBytes      int64 = 4 << 20
	MaxArchiveExtractedBytes int64 = 16 << 20
	MaxArchiveEntries              = 64
)

// ReadArchiveFile reads a plugin archive without allowing an oversized file to
// allocate unbounded memory. Callers may still compare it with signed metadata.
func ReadArchiveFile(name string) ([]byte, error) {
	file, err := os.Open(name)
	if err != nil {
		return nil, err
	}
	defer file.Close()

	data, err := io.ReadAll(io.LimitReader(file, MaxArchiveBytes+1))
	if err != nil {
		return nil, err
	}
	if int64(len(data)) > MaxArchiveBytes {
		return nil, fmt.Errorf("archive exceeds %d byte limit", MaxArchiveBytes)
	}
	return data, nil
}

// UnpackZip validates a plugin archive and returns its cleaned file paths and
// contents. It rejects unsafe paths, symlinks, duplicate entries, oversized
// entries and archives that expand beyond the installer's limits.
func UnpackZip(data []byte) (map[string][]byte, error) {
	if int64(len(data)) > MaxArchiveBytes {
		return nil, fmt.Errorf("archive exceeds %d byte limit", MaxArchiveBytes)
	}
	reader, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	if err != nil {
		return nil, err
	}
	files := make(map[string][]byte, min(len(reader.File), MaxArchiveEntries))
	err = WalkZip(reader, func(name string, r io.Reader) error {
		content, err := io.ReadAll(r)
		if err == nil {
			files[name] = content
		}
		return err
	})
	if err != nil {
		return nil, err
	}
	return files, nil
}

// WalkZip streams bounded entries to a staging directory or release verifier.
// The visitor must consume the full file so CRC and length checks run.
func WalkZip(reader *zip.Reader, visit func(string, io.Reader) error) error {
	if len(reader.File) > MaxArchiveEntries {
		return fmt.Errorf("zip contains %d entries, limit %d", len(reader.File), MaxArchiveEntries)
	}

	seen := make(map[string]struct{}, len(reader.File))
	var declaredTotal int64
	for _, file := range reader.File {
		name := strings.ReplaceAll(file.Name, "\\", "/")
		cleaned := path.Clean(name)
		if cleaned == "." || strings.HasPrefix(cleaned, "..") || path.IsAbs(cleaned) || strings.Contains(cleaned, "..") || strings.ContainsAny(cleaned, ":\x00") {
			return fmt.Errorf("zip entry path escapes archive: %s", file.Name)
		}
		key := strings.ToLower(cleaned)
		if _, exists := seen[key]; exists {
			return fmt.Errorf("zip contains duplicate entry: %s", cleaned)
		}
		seen[key] = struct{}{}
		if file.Mode()&os.ModeSymlink != 0 {
			return fmt.Errorf("zip contains symlink: %s", file.Name)
		}
		if file.FileInfo().IsDir() {
			continue
		}
		if file.UncompressedSize64 > uint64(MaxArchiveFileBytes) {
			return fmt.Errorf("zip file %s exceeds %d byte limit", cleaned, MaxArchiveFileBytes)
		}
		declaredTotal += int64(file.UncompressedSize64)
		if declaredTotal > MaxArchiveExtractedBytes {
			return fmt.Errorf("zip expands beyond %d byte limit", MaxArchiveExtractedBytes)
		}

		source, err := file.Open()
		if err != nil {
			return err
		}
		limited := &io.LimitedReader{R: source, N: int64(file.UncompressedSize64) + 1}
		readErr := visit(cleaned, limited)
		closeErr := source.Close()
		if readErr != nil {
			return readErr
		}
		if closeErr != nil {
			return closeErr
		}
		if limited.N != 1 {
			return fmt.Errorf("unexpected size for %s", cleaned)
		}
	}
	return nil
}
