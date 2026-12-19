package packarchive

import (
	"archive/zip"
	"bytes"
	"context"
	"errors"
	"io"
	"reflect"
	"strings"
	"testing"

	"github.com/holdennekt/sgame/backend/internal/domain"
	"github.com/holdennekt/sgame/backend/internal/interface/storage"
)

type memStore struct {
	objects   map[string][]byte
	failAfter int // uploads allowed before Upload fails; <0 never fails
	uploads   int
}

func newMemStore() *memStore { return &memStore{objects: map[string][]byte{}, failAfter: -1} }

func (m *memStore) Get(_ context.Context, key string) (io.ReadCloser, error) {
	b, ok := m.objects[key]
	if !ok {
		return nil, errors.New("not found")
	}
	return io.NopCloser(bytes.NewReader(b)), nil
}

func (m *memStore) Upload(_ context.Context, ui storage.UploadInput) error {
	if m.failAfter >= 0 && m.uploads >= m.failAfter {
		return errors.New("upload failed")
	}
	m.uploads++
	b, err := io.ReadAll(ui.Reader)
	if err != nil {
		return err
	}
	if int64(len(b)) != ui.Size {
		return errors.New("size mismatch")
	}
	m.objects[ui.Key] = b
	return nil
}

func (m *memStore) Delete(_ context.Context, key string) error {
	delete(m.objects, key)
	return nil
}

func ptr(s string) *string { return &s }

func sampleContent() Content {
	img := &domain.Attachment{Key: "public/img-1", Type: domain.Image, MimeType: "image/webp", Size: 3, Duration: 1, Status: domain.AttachmentReady}
	vid := &domain.Attachment{Key: "public/vid-1", Type: domain.Video, MimeType: "video/mp4", Size: 4, Duration: 12.5, Status: domain.AttachmentReady}
	shared := *img // same media used twice must be stored once
	return Content{
		Name: "Тестовий пак",
		Type: domain.Public,
		Rounds: []domain.Round{{
			Name: "R1",
			Categories: []domain.Category{{
				Name:    "C1",
				Comment: ptr("about c1"),
				Questions: []domain.Question{
					{
						HiddenQuestion: domain.HiddenQuestion{Round: "R1", Category: "C1", Index: 0, Value: 100},
						Type:           domain.Regular,
						Text:           ptr("q1"),
						Attachment:     img,
						Answers:        []string{"a1"},
						Comment:        &domain.Comment{Text: ptr("c"), Attachment: vid},
					},
					{
						HiddenQuestion: domain.HiddenQuestion{Round: "R1", Category: "C1", Index: 1, Value: 200},
						Type:           domain.Auction,
						Attachment:     &shared,
						Answers:        []string{"a2", "a2b"},
					},
				},
			}},
		}},
		FinalRound: domain.FinalRound{Categories: []domain.FinalRoundCategory{{
			HiddenFinalRoundCategory: domain.HiddenFinalRoundCategory{Name: "F1"},
			Question: domain.FinalRoundQuestion{
				HiddenFinalRoundQuestion: domain.HiddenFinalRoundQuestion{Category: "F1", Text: ptr("fq")},
				Answers:                  []string{"fa"},
			},
		}}},
	}
}

func TestExportImportRoundTrip(t *testing.T) {
	ctx := context.Background()
	src := newMemStore()
	src.objects["public/img-1"] = []byte("IMG")
	src.objects["public/vid-1"] = []byte("VIDE")

	var buf bytes.Buffer
	stats, err := Export(ctx, &buf, sampleContent(), src)
	if err != nil {
		t.Fatal(err)
	}
	if stats.Files != 2 || stats.Dropped != 0 {
		t.Fatalf("stats = %+v, want 2 files, 0 dropped", stats)
	}

	zr, err := zip.NewReader(bytes.NewReader(buf.Bytes()), int64(buf.Len()))
	if err != nil {
		t.Fatal(err)
	}
	dst := newMemStore()
	got, keys, err := Import(ctx, zr, dst)
	if err != nil {
		t.Fatal(err)
	}
	if len(keys) != 2 || len(dst.objects) != 2 {
		t.Fatalf("uploaded %d keys / %d objects, want 2", len(keys), len(dst.objects))
	}

	// keys are fresh and private; everything else must survive unchanged
	want := sampleContent()
	q0, q1 := got.Rounds[0].Categories[0].Questions[0], got.Rounds[0].Categories[0].Questions[1]
	for _, a := range []*domain.Attachment{q0.Attachment, q0.Comment.Attachment, q1.Attachment} {
		if !strings.HasPrefix(a.Key, "private/") {
			t.Errorf("imported key %q is not private", a.Key)
		}
	}
	if q0.Attachment.Key != q1.Attachment.Key {
		t.Error("shared media should map to one imported key")
	}
	if string(dst.objects[q0.Comment.Attachment.Key]) != "VIDE" {
		t.Error("video bytes did not survive the round trip")
	}
	for _, c := range []Content{want, got} {
		for _, q := range c.Rounds[0].Categories[0].Questions {
			q.Attachment.Key = ""
			if q.Comment != nil && q.Comment.Attachment != nil {
				q.Comment.Attachment.Key = ""
			}
		}
	}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("round trip changed content:\n got  %+v\n want %+v", got, want)
	}
}

func TestExportDropsUnreadyAttachments(t *testing.T) {
	c := sampleContent()
	c.Rounds[0].Categories[0].Questions[0].Comment.Attachment.Status = domain.AttachmentFailed
	src := newMemStore()
	src.objects["public/img-1"] = []byte("IMG")

	stats, err := Export(context.Background(), io.Discard, c, src)
	if err != nil {
		t.Fatal(err)
	}
	if stats.Files != 1 || stats.Dropped != 1 {
		t.Fatalf("stats = %+v, want 1 file, 1 dropped", stats)
	}
}

func TestExportFailsOnMissingMedia(t *testing.T) {
	_, err := Export(context.Background(), io.Discard, sampleContent(), newMemStore())
	if err == nil {
		t.Fatal("expected an error when media is missing from storage")
	}
}

func TestImportRollsBackOnUploadFailure(t *testing.T) {
	ctx := context.Background()
	src := newMemStore()
	src.objects["public/img-1"] = []byte("IMG")
	src.objects["public/vid-1"] = []byte("VIDE")
	var buf bytes.Buffer
	if _, err := Export(ctx, &buf, sampleContent(), src); err != nil {
		t.Fatal(err)
	}
	zr, _ := zip.NewReader(bytes.NewReader(buf.Bytes()), int64(buf.Len()))

	dst := newMemStore()
	dst.failAfter = 1
	if _, _, err := Import(ctx, zr, dst); err == nil {
		t.Fatal("expected upload failure")
	}
	if len(dst.objects) != 0 {
		t.Fatalf("%d objects left behind after a failed import", len(dst.objects))
	}
}

func TestImportRejectsMissingFile(t *testing.T) {
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	w, _ := zw.Create(ManifestName)
	_, _ = w.Write([]byte(`{"formatVersion":1,"name":"x","type":"public","rounds":[{"name":"r","categories":[{"name":"c","questions":[{"value":1,"type":"regular","answers":["a"],"attachment":{"file":"media/nope.webp","type":"image","mimeType":"image/webp"}}]}]}],"finalRound":{"categories":[]}}`))
	_ = zw.Close()
	zr, _ := zip.NewReader(bytes.NewReader(buf.Bytes()), int64(buf.Len()))

	dst := newMemStore()
	_, _, err := Import(context.Background(), zr, dst)
	if err == nil || !strings.Contains(err.Error(), "media/nope.webp") {
		t.Fatalf("expected a missing-file error, got %v", err)
	}
	if len(dst.objects) != 0 {
		t.Fatal("nothing should be uploaded when validation fails")
	}
}
