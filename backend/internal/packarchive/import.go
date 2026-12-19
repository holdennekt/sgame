package packarchive

import (
	"archive/zip"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"

	"github.com/google/uuid"
	"github.com/holdennekt/sgame/backend/internal/domain"
	"github.com/holdennekt/sgame/backend/internal/interface/storage"
)

type Uploader interface {
	Upload(ctx context.Context, ui storage.UploadInput) error
	Delete(ctx context.Context, key string) error
}

// Import uploads the archive's media to the compressed bucket under fresh private keys and returns the content
// with ready attachments pointing at them. Keys are returned so the caller can delete them if saving fails.
func Import(ctx context.Context, zr *zip.Reader, store Uploader) (Content, []string, error) {
	manifest, err := readManifest(zr)
	if err != nil {
		return Content{}, nil, err
	}

	files := map[string]*zip.File{}
	for _, f := range zr.File {
		files[f.Name] = f
	}

	// validate every reference before uploading anything
	var problems []error
	toContent(manifest, func(a *Attachment) *domain.Attachment {
		if a == nil {
			return nil
		}
		if _, ok := files[a.File]; !ok {
			problems = append(problems, fmt.Errorf("attachment file %q is missing from the archive", a.File))
		}
		switch a.Type {
		case domain.Image, domain.Audio, domain.Video:
		default:
			problems = append(problems, fmt.Errorf("attachment %q has unknown type %q", a.File, a.Type))
		}
		return nil
	})
	if len(problems) > 0 {
		return Content{}, nil, errors.Join(problems...)
	}

	uploaded := map[string]*domain.Attachment{} // archive file -> new attachment; shared files upload once
	var keys []string
	var uploadErr error
	content := toContent(manifest, func(a *Attachment) *domain.Attachment {
		if a == nil || uploadErr != nil {
			return nil
		}
		if att, ok := uploaded[a.File]; ok {
			clone := *att
			return &clone
		}
		f := files[a.File]
		att := &domain.Attachment{
			Key:      "private/" + uuid.NewString(), // drafts keep media private; publishing re-keys to the pack's type
			Type:     a.Type,
			MimeType: a.MimeType,
			Size:     int64(f.UncompressedSize64),
			Duration: a.Duration,
			Status:   domain.AttachmentReady,
		}
		if uploadErr = upload(ctx, store, f, att); uploadErr != nil {
			return nil
		}
		keys = append(keys, att.Key)
		uploaded[a.File] = att
		clone := *att
		return &clone
	})
	if uploadErr != nil {
		Cleanup(ctx, store, keys)
		return Content{}, nil, uploadErr
	}
	return content, keys, nil
}

func readManifest(zr *zip.Reader) (Pack, error) {
	var manifest Pack
	f, err := zr.Open(ManifestName)
	if err != nil {
		return manifest, fmt.Errorf("archive has no %s: %w", ManifestName, err)
	}
	defer func() { _ = f.Close() }()
	if err := json.NewDecoder(f).Decode(&manifest); err != nil {
		return manifest, fmt.Errorf("invalid %s: %w", ManifestName, err)
	}
	if manifest.FormatVersion != FormatVersion {
		return manifest, fmt.Errorf("unsupported archive format version %d (this build reads %d)", manifest.FormatVersion, FormatVersion)
	}
	return manifest, nil
}

func upload(ctx context.Context, store Uploader, f *zip.File, att *domain.Attachment) error {
	r, err := f.Open()
	if err != nil {
		return fmt.Errorf("opening %s: %w", f.Name, err)
	}
	defer func() { _ = r.Close() }()
	if err := store.Upload(ctx, storage.UploadInput{
		Key:      att.Key,
		Size:     att.Size,
		MimeType: att.MimeType,
		Type:     att.Type,
		Reader:   r,
	}); err != nil {
		return fmt.Errorf("uploading %s: %w", f.Name, err)
	}
	return nil
}

// Cleanup deletes uploaded keys, best effort.
func Cleanup(ctx context.Context, store Uploader, keys []string) {
	for _, key := range keys {
		if err := store.Delete(ctx, key); err != nil {
			slog.Error("failed to delete uploaded media during rollback", "key", key, "err", err)
		}
	}
}
