package gcp

import (
	"crypto/rand"
	"crypto/rsa"
	"crypto/x509"
	"encoding/json"
	"encoding/pem"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func generateTestPEM(t *testing.T) string {
	t.Helper()
	key, err := rsa.GenerateKey(rand.Reader, 2048)
	require.NoError(t, err)
	der, err := x509.MarshalPKCS8PrivateKey(key)
	require.NoError(t, err)
	return string(pem.EncodeToMemory(&pem.Block{
		Type:  "PRIVATE KEY",
		Bytes: der,
	}))
}

func TestCredentials(t *testing.T) {
	t.Run("explicit GCP_PRIVATE_KEY uses 2LO", func(t *testing.T) {
		pemKey := generateTestPEM(t)
		escaped := strings.ReplaceAll(pemKey, "\n", `\n`)

		t.Setenv("GCP_PRIVATE_KEY", escaped)
		t.Setenv("GCP_CLIENT_EMAIL", "checker@test-project.iam.gserviceaccount.com")
		t.Setenv("GCP_PRIVATE_KEY_ID", "test-key-id")

		creds, err := Credentials()
		require.NoError(t, err)
		require.NotNil(t, creds)
	})

	t.Run("missing GCP_CLIENT_EMAIL with GCP_PRIVATE_KEY returns token provider error", func(t *testing.T) {
		t.Setenv("GCP_PRIVATE_KEY", "not-a-valid-pem-key")
		t.Setenv("GCP_CLIENT_EMAIL", "")
		t.Setenv("GCP_PRIVATE_KEY_ID", "test-key-id")

		creds, err := Credentials()
		require.Error(t, err)
		assert.Nil(t, creds)
		assert.Contains(t, err.Error(), "creating token provider")
	})

	t.Run("invalid GCP_PRIVATE_KEY fails when minting token", func(t *testing.T) {
		t.Setenv("GCP_PRIVATE_KEY", "not-a-valid-pem-key")
		t.Setenv("GCP_CLIENT_EMAIL", "checker@test-project.iam.gserviceaccount.com")
		t.Setenv("GCP_PRIVATE_KEY_ID", "test-key-id")

		creds, err := Credentials()
		require.NoError(t, err)
		require.NotNil(t, creds)
		_, tokenErr := creds.Token(t.Context())
		require.Error(t, tokenErr)
	})

	t.Run("empty GCP_PRIVATE_KEY falls back to ADC", func(t *testing.T) {
		pemKey := generateTestPEM(t)
		saPath := filepath.Join(t.TempDir(), "sa.json")
		saJSON, err := json.Marshal(map[string]string{
			"type":           "service_account",
			"project_id":     "test-project",
			"private_key_id": "test-key-id",
			"private_key":    pemKey,
			"client_email":   "checker@test-project.iam.gserviceaccount.com",
			"client_id":      "1234567890",
			"token_uri":      "https://oauth2.googleapis.com/token",
		})
		require.NoError(t, err)
		require.NoError(t, os.WriteFile(saPath, saJSON, 0o600))

		t.Setenv("GCP_PRIVATE_KEY", "")
		t.Setenv("GCP_CLIENT_EMAIL", "")
		t.Setenv("GCP_PRIVATE_KEY_ID", "")
		t.Setenv("GOOGLE_APPLICATION_CREDENTIALS", saPath)

		creds, err := Credentials()
		require.NoError(t, err)
		require.NotNil(t, creds)
	})
}
