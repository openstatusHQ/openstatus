package gcp

import (
	"fmt"
	"os"
	"strings"

	"cloud.google.com/go/auth"
	"cloud.google.com/go/auth/credentials"
)

const cloudPlatformScope = "https://www.googleapis.com/auth/cloud-platform"

// Credentials builds the service account credentials shared by every GCP
// client of the checker. When GCP_PRIVATE_KEY is set, it uses the explicit
// 2LO service account env vars; otherwise it falls back to Application Default
// Credentials (e.g. GCE VM metadata / Workload Identity).
func Credentials() (*auth.Credentials, error) {
	rawKey := os.Getenv("GCP_PRIVATE_KEY")
	if rawKey == "" {
		creds, err := credentials.DetectDefault(&credentials.DetectOptions{
			Scopes: []string{cloudPlatformScope},
		})
		if err != nil {
			return nil, fmt.Errorf("detecting default credentials: %w", err)
		}
		return creds, nil
	}

	privateKey := strings.ReplaceAll(rawKey, "\\n", "\n")
	opts := &auth.Options2LO{
		Email:        os.Getenv("GCP_CLIENT_EMAIL"),
		PrivateKey:   []byte(privateKey),
		PrivateKeyID: os.Getenv("GCP_PRIVATE_KEY_ID"),
		Scopes: []string{
			cloudPlatformScope,
		},
		TokenURL: "https://oauth2.googleapis.com/token",
	}

	tp, err := auth.New2LOTokenProvider(opts)
	if err != nil {
		return nil, fmt.Errorf("creating token provider: %w", err)
	}

	return auth.NewCredentials(&auth.CredentialsOptions{
		TokenProvider: tp,
	}), nil
}
