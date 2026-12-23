// Package storetest opens throwaway stores for tests. The plugin does not use it.
package storetest

import (
	"database/sql"
	"fmt"
	"net/url"
	"os"
	"testing"
	"time"

	_ "github.com/jackc/pgx/v5/stdlib" // postgres driver
	_ "modernc.org/sqlite"             // sqlite driver

	"github.com/kenissonmelo/keninduty/pkg/core/store"
)

// Open gives a store on a file, or on PostgreSQL when
// KENINDUTY_TEST_POSTGRES holds a connection URL: each file gets its schema.
func Open(t testing.TB, path string) (*store.SQL, error) {
	dsn := os.Getenv("KENINDUTY_TEST_POSTGRES")
	if dsn == "" {
		db, err := sql.Open("sqlite", "file:"+path+"?_pragma=busy_timeout(5000)&_pragma=journal_mode(WAL)")
		if err != nil {
			return nil, err
		}
		db.SetMaxOpenConns(1)
		return store.New(db, false)
	}
	schema := fmt.Sprintf("t%d", schemaOf(path))
	admin, err := sql.Open("pgx", dsn)
	if err != nil {
		return nil, err
	}
	defer func() { _ = admin.Close() }()
	if _, err := admin.Exec("CREATE SCHEMA IF NOT EXISTS " + schema); err != nil {
		return nil, err
	}
	u, err := url.Parse(dsn)
	if err != nil {
		return nil, err
	}
	q := u.Query()
	q.Set("search_path", schema)
	u.RawQuery = q.Encode()
	return store.OpenPostgres(u.String())
}

var (
	started = time.Now().UnixNano()
	schemas = map[string]int64{}
)

// schemaOf keeps one schema for each path, so reopening finds the same data.
func schemaOf(path string) int64 {
	if _, ok := schemas[path]; !ok {
		schemas[path] = started + int64(len(schemas))
	}
	return schemas[path]
}
