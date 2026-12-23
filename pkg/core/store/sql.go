// Package store persists engine state in SQLite or PostgreSQL.
package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"strconv"
	"strings"
	"time"

	_ "github.com/jackc/pgx/v5/stdlib" // postgres driver
	_ "modernc.org/sqlite"             // sqlite driver

	"github.com/kenissonmelo/keninduty/pkg/core"
)

// SQL implements core.Store.
type SQL struct {
	db       *sql.DB
	postgres bool
}

var _ core.Store = (*SQL)(nil)

// AuditEntry records who changed what.
type AuditEntry struct {
	At     time.Time `json:"at"`
	User   string    `json:"user"`
	Action string    `json:"action"`
}

const schema = `
CREATE TABLE IF NOT EXISTS docs (org BIGINT, name TEXT, body TEXT, PRIMARY KEY (org, name));
CREATE TABLE IF NOT EXISTS seen (k TEXT PRIMARY KEY, at BIGINT);
CREATE TABLE IF NOT EXISTS incidents (id TEXT PRIMARY KEY, org BIGINT, active INTEGER, created BIGINT, version BIGINT, body TEXT);
CREATE INDEX IF NOT EXISTS incidents_org ON incidents (org, active, created);
CREATE TABLE IF NOT EXISTS counters (k TEXT PRIMARY KEY, n BIGINT);
CREATE TABLE IF NOT EXISTS audit (org BIGINT, at BIGINT, body TEXT);
`

// OpenSQLite opens a single replica store in a local file.
func OpenSQLite(path string) (*SQL, error) {
	db, err := sql.Open("sqlite", "file:"+path+"?_pragma=busy_timeout(5000)&_pragma=journal_mode(WAL)")
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1)
	return migrate(&SQL{db: db})
}

// OpenPostgres opens a store shared by several Grafana replicas.
func OpenPostgres(dsn string) (*SQL, error) {
	db, err := sql.Open("pgx", dsn)
	if err != nil {
		return nil, errors.New("invalid postgres connection string")
	}
	db.SetMaxOpenConns(5)
	return migrate(&SQL{db: db, postgres: true})
}

func migrate(s *SQL) (*SQL, error) {
	for _, stmt := range strings.Split(schema, ";") {
		if strings.TrimSpace(stmt) == "" {
			continue
		}
		if _, err := s.db.Exec(stmt); err != nil {
			_ = s.db.Close()
			return nil, err
		}
	}
	return s, nil
}

// Close releases the database.
func (s *SQL) Close() error { return s.db.Close() }

// q rewrites ? placeholders for postgres.
func (s *SQL) q(query string) string {
	if !s.postgres {
		return query
	}
	var b strings.Builder
	n := 0
	for _, r := range query {
		if r == '?' {
			n++
			b.WriteString("$" + strconv.Itoa(n))
			continue
		}
		b.WriteRune(r)
	}
	return b.String()
}

func (s *SQL) exec(ctx context.Context, query string, args ...any) (int64, error) {
	res, err := s.db.ExecContext(ctx, s.q(query), args...)
	if err != nil {
		return 0, err
	}
	return res.RowsAffected()
}

func (s *SQL) Config(ctx context.Context, org int64) (core.Config, error) {
	var c core.Config
	var body string
	err := s.db.QueryRowContext(ctx, s.q("SELECT body FROM docs WHERE org = ? AND name = 'config'"), org).Scan(&body)
	if errors.Is(err, sql.ErrNoRows) {
		return c, nil
	}
	if err != nil {
		return c, err
	}
	return c, json.Unmarshal([]byte(body), &c)
}

func (s *SQL) PutConfig(ctx context.Context, org int64, c core.Config) error {
	body, err := json.Marshal(c)
	if err != nil {
		return err
	}
	_, err = s.exec(ctx, "INSERT INTO docs (org, name, body) VALUES (?, 'config', ?) ON CONFLICT (org, name) DO UPDATE SET body = excluded.body", org, string(body))
	return err
}

func (s *SQL) MarkSeen(ctx context.Context, key string, now, expireBefore time.Time) (bool, error) {
	var expire int64
	if !expireBefore.IsZero() {
		expire = expireBefore.Unix()
	}
	n, err := s.exec(ctx, "INSERT INTO seen (k, at) VALUES (?, ?) ON CONFLICT (k) DO UPDATE SET at = excluded.at WHERE seen.at < ?", key, now.Unix(), expire)
	return n > 0, err
}

func (s *SQL) Forget(ctx context.Context, key string) error {
	_, err := s.exec(ctx, "DELETE FROM seen WHERE k = ?", key)
	return err
}

func active(in core.Incident) int {
	if in.Active() {
		return 1
	}
	return 0
}

func (s *SQL) Create(ctx context.Context, in core.Incident) error {
	body, err := json.Marshal(in)
	if err != nil {
		return err
	}
	_, err = s.exec(ctx, "INSERT INTO incidents (id, org, active, created, version, body) VALUES (?, ?, ?, ?, ?, ?)",
		in.ID, in.OrgID, active(in), in.CreatedAt.UnixNano(), in.Version, string(body))
	return err
}

func (s *SQL) Update(ctx context.Context, in core.Incident) error {
	old := in.Version
	in.Version++
	body, err := json.Marshal(in)
	if err != nil {
		return err
	}
	n, err := s.exec(ctx, "UPDATE incidents SET active = ?, version = ?, body = ? WHERE id = ? AND org = ? AND version = ?",
		active(in), in.Version, string(body), in.ID, in.OrgID, old)
	if err == nil && n == 0 {
		return core.ErrConflict
	}
	return err
}

func (s *SQL) query(ctx context.Context, query string, args ...any) ([]core.Incident, error) {
	rows, err := s.db.QueryContext(ctx, s.q(query), args...)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()
	out := []core.Incident{}
	for rows.Next() {
		var body string
		var in core.Incident
		if err := rows.Scan(&body); err != nil {
			return nil, err
		}
		if err := json.Unmarshal([]byte(body), &in); err != nil {
			return nil, err
		}
		out = append(out, in)
	}
	return out, rows.Err()
}

func (s *SQL) Get(ctx context.Context, org int64, id string) (core.Incident, error) {
	l, err := s.query(ctx, "SELECT body FROM incidents WHERE org = ? AND id = ?", org, id)
	if err != nil {
		return core.Incident{}, err
	}
	if len(l) == 0 {
		return core.Incident{}, errors.New("incident not found")
	}
	return l[0], nil
}

func (s *SQL) List(ctx context.Context, org int64, limit int) ([]core.Incident, error) {
	return s.query(ctx, "SELECT body FROM incidents WHERE org = ? ORDER BY created DESC LIMIT ?", org, limit)
}

func (s *SQL) Active(ctx context.Context, org int64) ([]core.Incident, error) {
	return s.query(ctx, "SELECT body FROM incidents WHERE org = ? AND active = 1 ORDER BY created", org)
}

func (s *SQL) Count(ctx context.Context, key string) (int, error) {
	var n int
	err := s.db.QueryRowContext(ctx, s.q("INSERT INTO counters (k, n) VALUES (?, 1) ON CONFLICT (k) DO UPDATE SET n = counters.n + 1 RETURNING n"), key).Scan(&n)
	return n, err
}

// Audit appends an entry.
func (s *SQL) Audit(ctx context.Context, org int64, e AuditEntry) error {
	body, err := json.Marshal(e)
	if err != nil {
		return err
	}
	_, err = s.exec(ctx, "INSERT INTO audit (org, at, body) VALUES (?, ?, ?)", org, e.At.UnixNano(), string(body))
	return err
}

// AuditLog returns the latest entries.
func (s *SQL) AuditLog(ctx context.Context, org int64, limit int) ([]AuditEntry, error) {
	rows, err := s.db.QueryContext(ctx, s.q("SELECT body FROM audit WHERE org = ? ORDER BY at DESC LIMIT ?"), org, limit)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()
	out := []AuditEntry{}
	for rows.Next() {
		var body string
		var e AuditEntry
		if err := rows.Scan(&body); err != nil {
			return nil, err
		}
		if err := json.Unmarshal([]byte(body), &e); err != nil {
			return nil, err
		}
		out = append(out, e)
	}
	return out, rows.Err()
}

// Purge removes finished history older than before.
func (s *SQL) Purge(ctx context.Context, org int64, before time.Time) error {
	if _, err := s.exec(ctx, "DELETE FROM incidents WHERE org = ? AND active = 0 AND created < ?", org, before.UnixNano()); err != nil {
		return err
	}
	if _, err := s.exec(ctx, "DELETE FROM audit WHERE org = ? AND at < ?", org, before.UnixNano()); err != nil {
		return err
	}
	_, err := s.exec(ctx, "DELETE FROM seen WHERE k LIKE ? AND at < ?", strconv.FormatInt(org, 10)+"|%", before.Unix())
	return err
}
