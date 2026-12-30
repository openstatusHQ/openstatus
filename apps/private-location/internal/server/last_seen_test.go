package server_test

import (
	"database/sql"
	"testing"
	"time"

	"github.com/jmoiron/sqlx"
	"github.com/openstatushq/openstatus/apps/private-location/internal/server"
	"github.com/stretchr/testify/require"
)

func TestLastSeen_SkipsRecentValue(t *testing.T) {
	now := time.Now()
	contacts := []struct {
		name string
		call func(t *testing.T, db *sqlx.DB) error
	}{
		{"ingest", func(t *testing.T, db *sqlx.DB) error {
			return ingestHTTP(server.NewPrivateLocationServer(db, getTBClient(t.Context())), "check")
		}},
		{"monitor fetch", func(t *testing.T, db *sqlx.DB) error {
			_, err := fetchMonitors(t, db)
			return err
		}},
	}
	tests := []struct {
		name    string
		stored  sql.NullInt64
		written bool
	}{
		{"never seen", sql.NullInt64{}, true},
		{"1 minute old", sql.NullInt64{Int64: now.Add(-time.Minute).Unix(), Valid: true}, false},
		{"6 minutes old", sql.NullInt64{Int64: now.Add(-6 * time.Minute).Unix(), Valid: true}, true},
	}

	for _, contact := range contacts {
		for _, tt := range tests {
			t.Run(contact.name+"/"+tt.name, func(t *testing.T) {
				db := testDB()
				db.MustExec("UPDATE private_location SET last_seen_at = ? WHERE token = 'my-secret-key'", tt.stored)

				require.NoError(t, contact.call(t, db))

				var got sql.NullInt64
				require.NoError(t, db.Get(&got, "SELECT last_seen_at FROM private_location WHERE token = 'my-secret-key'"))
				if tt.written {
					require.GreaterOrEqual(t, got.Int64, now.Unix())
				} else {
					require.Equal(t, tt.stored, got)
				}
			})
		}
	}
}
