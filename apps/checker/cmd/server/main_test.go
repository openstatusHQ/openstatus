package main

import (
	"os"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestResolveRegion(t *testing.T) {
	unsetEnv := func(t *testing.T, keys ...string) {
		t.Helper()
		for _, k := range keys {
			t.Setenv(k, "")
			require.NoError(t, os.Unsetenv(k))
		}
	}

	allRegionKeys := []string{
		"FLY_REGION",
		"KOYEB_REGION",
		"RAILWAY_REPLICA_REGION",
		"GCP_REGION",
		"REGION",
	}

	t.Run("fly uses FLY_REGION with REGION fallback", func(t *testing.T) {
		unsetEnv(t, allRegionKeys...)
		t.Setenv("FLY_REGION", "ams")
		got, err := resolveRegion("fly")
		require.NoError(t, err)
		assert.Equal(t, "ams", got)

		unsetEnv(t, allRegionKeys...)
		t.Setenv("REGION", "fra")
		got, err = resolveRegion("fly")
		require.NoError(t, err)
		assert.Equal(t, "fra", got)
	})

	t.Run("koyeb prefixes region", func(t *testing.T) {
		unsetEnv(t, allRegionKeys...)
		t.Setenv("KOYEB_REGION", "fra")
		got, err := resolveRegion("koyeb")
		require.NoError(t, err)
		assert.Equal(t, "koyeb_fra", got)
	})

	t.Run("railway prefixes region", func(t *testing.T) {
		unsetEnv(t, allRegionKeys...)
		t.Setenv("RAILWAY_REPLICA_REGION", "us-west2")
		got, err := resolveRegion("railway")
		require.NoError(t, err)
		assert.Equal(t, "railway_us-west2", got)
	})

	t.Run("gcp uses GCP_REGION, falls back to REGION and local", func(t *testing.T) {
		unsetEnv(t, allRegionKeys...)
		t.Setenv("GCP_REGION", "europe-west4")
		got, err := resolveRegion("gcp")
		require.NoError(t, err)
		assert.Equal(t, "gcp_europe-west4", got)

		unsetEnv(t, allRegionKeys...)
		t.Setenv("REGION", "me-central1")
		got, err = resolveRegion("gcp")
		require.NoError(t, err)
		assert.Equal(t, "gcp_me-central1", got)

		unsetEnv(t, allRegionKeys...)
		got, err = resolveRegion("gcp")
		require.NoError(t, err)
		assert.Equal(t, "gcp_local", got)
	})

	t.Run("unsupported provider returns error", func(t *testing.T) {
		_, err := resolveRegion("unknown")
		require.Error(t, err)
		assert.Contains(t, err.Error(), "unsupported cloud provider")
	})
}
