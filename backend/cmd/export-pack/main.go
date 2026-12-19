// export-pack writes a pack (or draft) to a zip of pack.json plus its compressed media; import-pack reads it back.
package main

import (
	"context"
	"flag"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"regexp"
	"strings"

	"github.com/holdennekt/sgame/backend/cmd/internal/cliutil"
	mongoDatabase "github.com/holdennekt/sgame/backend/internal/infrastructure/database/mongo"
	"github.com/holdennekt/sgame/backend/internal/packarchive"
)

func main() {
	packId := flag.String("pack", "", "id of the published pack to export")
	draftId := flag.String("draft", "", "id of the draft to export (instead of -pack)")
	out := flag.String("out", "", "output zip path, or - for stdout (default: ./<pack name>.zip)")
	flag.Usage = func() {
		fmt.Fprintf(flag.CommandLine.Output(), "Usage: export-pack -pack <id> | -draft <id> [-out file.zip | -out -]\n\n")
		flag.PrintDefaults()
	}
	flag.Parse()

	if (*packId == "") == (*draftId == "") {
		flag.Usage()
		os.Exit(2)
	}
	if *out == "-" && isTerminal(os.Stdout) {
		log.Fatal("refusing to write a zip to a terminal: redirect stdout to a file (with docker compose exec, pass -T)")
	}

	ctx := context.Background()
	env, err := cliutil.Connect(ctx)
	if err != nil {
		log.Fatal(err)
	}
	defer env.Close()

	var content packarchive.Content
	if *packId != "" {
		pack, err := mongoDatabase.NewPackRepository(env.DB).GetById(ctx, *packId)
		if err != nil {
			log.Fatal(err)
		}
		content = packarchive.Content{Name: pack.Name, Type: pack.Type, Rounds: pack.Rounds, FinalRound: pack.FinalRound}
	} else {
		draft, err := mongoDatabase.NewPackDraftRepository(env.DB).GetById(ctx, *draftId)
		if err != nil {
			log.Fatal(err)
		}
		content = packarchive.Content{Name: draft.Name, Type: draft.Type, Rounds: draft.Rounds, FinalRound: draft.FinalRound}
	}

	path := *out
	var stats packarchive.ExportStats
	switch path {
	case "-":
		path = "stdout"
		stats, err = packarchive.Export(ctx, os.Stdout, content, env.Compressed)
	case "":
		path = safeFileName(content.Name) + ".zip"
		fallthrough
	default:
		stats, err = exportToFile(ctx, path, content, env)
	}
	if err != nil {
		log.Fatalf("export failed: %v", err)
	}

	log.Printf("exported %q to %s (%d media files)", content.Name, path, stats.Files)
	if stats.Dropped > 0 {
		log.Printf("WARNING: %d attachments were pending or failed and were left out", stats.Dropped)
	}
}

// exportToFile writes next to the target and renames, so a failed export never leaves a half-written zip behind.
func exportToFile(ctx context.Context, path string, content packarchive.Content, env *cliutil.Env) (packarchive.ExportStats, error) {
	tmp, err := os.CreateTemp(filepath.Dir(path), ".export-pack-*.zip")
	if err != nil {
		return packarchive.ExportStats{}, err
	}
	defer func() { _ = os.Remove(tmp.Name()) }()

	stats, err := packarchive.Export(ctx, tmp, content, env.Compressed)
	if closeErr := tmp.Close(); err == nil {
		err = closeErr
	}
	if err == nil {
		err = os.Chmod(tmp.Name(), 0o644) // CreateTemp makes it 0600
	}
	if err == nil {
		err = os.Rename(tmp.Name(), path)
	}
	return stats, err
}

func isTerminal(f *os.File) bool {
	fi, err := f.Stat()
	return err == nil && fi.Mode()&os.ModeCharDevice != 0
}

var unsafeChars = regexp.MustCompile(`[/\\:*?"<>|\x00-\x1f]+`)

func safeFileName(name string) string {
	name = strings.TrimSpace(unsafeChars.ReplaceAllString(name, "_"))
	if name == "" || name == "." || name == ".." {
		return "pack"
	}
	return name
}
