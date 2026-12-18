package service

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/holdennekt/sgame/backend/internal/domain"
	"gopkg.in/vansante/go-ffprobe.v2"
)

func TestTranscodeTimeout(t *testing.T) {
	tests := []struct {
		name     string
		fileType domain.FileType
		duration float64
		want     time.Duration
	}{
		{"still image gets the floor", domain.Image, 0, TRANSCODE_TIMEOUT_MIN},
		{"short video gets the floor", domain.Video, 10, TRANSCODE_TIMEOUT_MIN},
		{"video scales with duration", domain.Video, 60, 30*time.Second + 2*time.Minute},
		{"audio scales slower", domain.Audio, 120, 30*time.Second + time.Minute},
		{"long video hits the ceiling", domain.Video, 3600, TRANSCODE_TIMEOUT_MAX},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := transcodeTimeout(tt.fileType, tt.duration); got != tt.want {
				t.Errorf("transcodeTimeout(%v, %v) = %v, want %v", tt.fileType, tt.duration, got, tt.want)
			}
		})
	}
}

func TestTranscodeTimeoutErrorIsTerminal(t *testing.T) {
	var err error = ContentError{Err: errTranscodeTimeout}
	var ce ContentError
	if !errors.As(err, &ce) || !errors.Is(err, errTranscodeTimeout) {
		t.Fatal("timeout error must be a ContentError that unwraps to errTranscodeTimeout")
	}
}

func TestVideoTranscodeWaitsForSlot(t *testing.T) {
	s := &AttachmentProcessorService{videoSlots: make(chan struct{}, 1)}
	s.videoSlots <- struct{}{} // the only slot is taken

	probe := &ffprobe.ProbeData{
		Format:  &ffprobe.Format{DurationSeconds: 10},
		Streams: []*ffprobe.Stream{{CodecType: "video", CodecName: "h264"}},
	}
	ctx, cancel := context.WithTimeout(context.Background(), 50*time.Millisecond)
	defer cancel()

	// ffmpeg never starts: the call must block on the slot until ctx ends, and stay a transient error
	_, err := s.transcode(ctx, probe, "/nonexistent-in", "/nonexistent-out")
	if !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("expected to give up waiting with ctx error, got %v", err)
	}
	var ce ContentError
	if errors.As(err, &ce) {
		t.Fatal("waiting for a slot during shutdown must not mark the attachment failed")
	}
	if len(s.videoSlots) != 1 {
		t.Fatal("slot accounting changed although no slot was acquired")
	}
}
