// import-pack loads a zip written by export-pack as a new draft owned by the given user, who then reviews and publishes it.
package main

import (
	"archive/zip"
	"context"
	"errors"
	"flag"
	"fmt"
	"io"
	"log"
	"os"
	"time"

	"github.com/holdennekt/sgame/backend/cmd/internal/cliutil"
	"github.com/holdennekt/sgame/backend/internal/domain"
	mongoDatabase "github.com/holdennekt/sgame/backend/internal/infrastructure/database/mongo"
	"github.com/holdennekt/sgame/backend/internal/packarchive"
)

func main() {
	login := flag.String("user", "", "login of the user who will own the imported draft")
	name := flag.String("name", "", "override the pack name stored in the archive")
	flag.Usage = func() {
		fmt.Fprintf(flag.CommandLine.Output(), "Usage: import-pack -user <login> [-name <new name>] <file.zip | ->\n\n")
		fmt.Fprintf(flag.CommandLine.Output(), "Pass - to read the zip from stdin.\n\n")
		flag.PrintDefaults()
	}
	flag.Parse()

	if *login == "" || flag.NArg() != 1 {
		flag.Usage()
		os.Exit(2)
	}

	// run returns instead of exiting so its deferred cleanup (temp file, connections) always happens
	if err := run(*login, *name, flag.Arg(0)); err != nil {
		log.Fatal(err)
	}
}

func run(login, name, path string) error {
	if path == "-" {
		tmp, err := bufferStdin()
		if err != nil {
			return err
		}
		defer func() { _ = os.Remove(tmp) }()
		path = tmp
	}

	zr, err := zip.OpenReader(path)
	if err != nil {
		return err
	}
	defer func() { _ = zr.Close() }()

	ctx := context.Background()
	env, err := cliutil.Connect(ctx)
	if err != nil {
		return err
	}
	defer env.Close()

	owner, err := mongoDatabase.NewUserRepository(env.DB).GetByLogin(ctx, login)
	if err != nil {
		return err
	}

	content, keys, err := packarchive.Import(ctx, &zr.Reader, env.Compressed)
	if err != nil {
		return fmt.Errorf("import failed: %w", err)
	}
	if name != "" {
		content.Name = name
	}

	now := time.Now()
	id, err := mongoDatabase.NewPackDraftRepository(env.DB).Create(ctx, &domain.PackDraft{
		CreatedBy:  owner.User,
		Name:       content.Name,
		Type:       content.Type,
		Rounds:     content.Rounds,
		FinalRound: content.FinalRound,
		CreatedAt:  now,
		UpdatedAt:  now,
	})
	if err != nil {
		packarchive.Cleanup(ctx, env.Compressed, keys)
		return fmt.Errorf("saving draft failed: %w", err)
	}

	log.Printf("imported %q as draft %s for %s (%d media files); open it in the pack editor to review and publish", content.Name, id, login, len(keys))
	return nil
}

// bufferStdin saves stdin to a temp file: a zip's index sits at its end, so reading one needs random access a pipe can't give.
func bufferStdin() (string, error) {
	if fi, err := os.Stdin.Stat(); err == nil && fi.Mode()&os.ModeCharDevice != 0 {
		return "", errors.New("stdin is a terminal: pipe the zip in, e.g. import-pack -user <login> - < pack.zip (with docker compose exec, pass -T)")
	}
	tmp, err := os.CreateTemp("", "import-pack-*.zip")
	if err != nil {
		return "", err
	}
	_, err = io.Copy(tmp, os.Stdin)
	if closeErr := tmp.Close(); err == nil {
		err = closeErr
	}
	if err != nil {
		_ = os.Remove(tmp.Name())
		return "", fmt.Errorf("reading stdin: %w", err)
	}
	return tmp.Name(), nil
}
