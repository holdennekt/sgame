// Package cliutil connects one-off admin commands to Mongo and the compressed bucket from the usual env vars.
package cliutil

import (
	"context"
	"fmt"
	"os"
	"strconv"

	"github.com/holdennekt/sgame/backend/internal/config"
	storageFactory "github.com/holdennekt/sgame/backend/internal/infrastructure/storage/factory"
	"github.com/holdennekt/sgame/backend/internal/interface/storage"
	"github.com/joho/godotenv"
	"go.mongodb.org/mongo-driver/mongo"
	"go.mongodb.org/mongo-driver/mongo/options"
)

type Env struct {
	DB         *mongo.Database
	Compressed storage.Storage
	close      func()
}

func (e *Env) Close() { e.close() }

// Connect reads only what these commands need, unlike config.Load, which also demands server-only vars.
func Connect(ctx context.Context) (*Env, error) {
	_ = godotenv.Load()

	required := []string{"MONGO_ROOT_USER", "MONGO_ROOT_PASSWORD", "MONGO_NAME", "STORAGE_PROVIDER", "PROCESSED_BUCKET_NAME"}
	var missing []string
	for _, k := range required {
		if os.Getenv(k) == "" {
			missing = append(missing, k)
		}
	}
	if len(missing) > 0 {
		return nil, fmt.Errorf("missing required env vars: %v", missing)
	}

	minioUseSSL, _ := strconv.ParseBool(os.Getenv("MINIO_USE_SSL"))
	cfg := &config.Config{
		StorageProvider: os.Getenv("STORAGE_PROVIDER"),
		MinioEndpoint:   getenv("MINIO_ENDPOINT", "localhost:9000"),
		MinioUser:       os.Getenv("MINIO_ROOT_USER"),
		MinioPassword:   os.Getenv("MINIO_ROOT_PASSWORD"),
		MinioUseSSL:     minioUseSSL,
		UserAgent:       getenv("USER_AGENT", "SGame/1.0"),
	}

	uri := fmt.Sprintf(
		"mongodb://%s:%s@%s:%s/%s?authSource=admin",
		os.Getenv("MONGO_ROOT_USER"),
		os.Getenv("MONGO_ROOT_PASSWORD"),
		getenv("MONGO_HOST", "localhost"),
		getenv("MONGO_PORT", "27017"),
		os.Getenv("MONGO_NAME"),
	)
	conn, err := mongo.Connect(ctx, options.Client().ApplyURI(uri))
	if err != nil {
		return nil, fmt.Errorf("connecting to mongodb: %w", err)
	}
	if err := conn.Ping(ctx, nil); err != nil {
		_ = conn.Disconnect(ctx)
		return nil, fmt.Errorf("connecting to mongodb: %w", err)
	}

	store, err := storageFactory.New(ctx, cfg, os.Getenv("PROCESSED_BUCKET_NAME"), true)
	if err != nil {
		_ = conn.Disconnect(ctx)
		return nil, fmt.Errorf("initializing storage: %w", err)
	}

	return &Env{
		DB:         conn.Database(os.Getenv("MONGO_NAME")),
		Compressed: store,
		close:      func() { _ = conn.Disconnect(context.Background()) },
	}, nil
}

func getenv(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}
