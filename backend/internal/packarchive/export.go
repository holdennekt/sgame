package packarchive

import (
	"archive/zip"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"mime"
	"path"
	"time"

	"github.com/holdennekt/sgame/backend/internal/domain"
)

type Getter interface {
	Get(ctx context.Context, key string) (io.ReadCloser, error)
}

type ExportStats struct {
	Files   int
	Dropped int // attachments left out because they were pending or failed
}

// Export writes c as a zip to w, reading media from the compressed bucket.
func Export(ctx context.Context, w io.Writer, c Content, store Getter) (ExportStats, error) {
	var stats ExportStats
	keyToFile := map[string]string{}
	var order []string // deterministic zip layout

	manifest := toArchive(c, func(a *domain.Attachment) *Attachment {
		if a == nil {
			return nil
		}
		if !a.IsReady() {
			slog.Warn("leaving out attachment that is not ready", "key", a.Key, "status", a.Status)
			stats.Dropped++
			return nil
		}
		file, ok := keyToFile[a.Key]
		if !ok {
			file = MediaDir + path.Base(a.Key) + extension(a.MimeType)
			keyToFile[a.Key] = file
			order = append(order, a.Key)
		}
		return &Attachment{File: file, Type: a.Type, MimeType: a.MimeType, Duration: a.Duration}
	})

	zw := zip.NewWriter(w)
	now := time.Now()

	mw, err := zw.CreateHeader(&zip.FileHeader{Name: ManifestName, Method: zip.Deflate, Modified: now})
	if err != nil {
		return stats, err
	}
	enc := json.NewEncoder(mw)
	enc.SetIndent("", "  ")
	enc.SetEscapeHTML(false)
	if err := enc.Encode(manifest); err != nil {
		return stats, fmt.Errorf("writing %s: %w", ManifestName, err)
	}

	for _, key := range order {
		// media is already compressed, deflating it again only costs time
		fw, err := zw.CreateHeader(&zip.FileHeader{Name: keyToFile[key], Method: zip.Store, Modified: now})
		if err != nil {
			return stats, err
		}
		if err := copyObject(ctx, store, key, fw); err != nil {
			return stats, err
		}
		stats.Files++
	}
	return stats, zw.Close()
}

func copyObject(ctx context.Context, store Getter, key string, w io.Writer) error {
	r, err := store.Get(ctx, key)
	if err != nil {
		return fmt.Errorf("reading %s: %w", key, err)
	}
	defer func() { _ = r.Close() }()
	if _, err := io.Copy(w, r); err != nil {
		return fmt.Errorf("reading %s: %w", key, err)
	}
	return nil
}

var knownExtensions = map[string]string{
	"image/webp": ".webp",
	"audio/mp4":  ".m4a",
	"video/mp4":  ".mp4",
}

func extension(mimeType string) string {
	if ext, ok := knownExtensions[mimeType]; ok {
		return ext
	}
	if exts, _ := mime.ExtensionsByType(mimeType); len(exts) > 0 {
		return exts[0]
	}
	return ""
}
