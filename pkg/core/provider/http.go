// Package provider talks to the external telephony and voice services.
package provider

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"time"
)

var client = &http.Client{Timeout: 20 * time.Second}

const maxResponse = 10 << 20

// StatusError is an unsuccessful HTTP answer. The response body is left out on
// purpose: providers echo request data that may include credentials.
type StatusError struct {
	Service string
	Code    int
	// Detail is a numeric provider error code, safe to show.
	Detail int
}

func (e *StatusError) Error() string {
	if e.Detail != 0 {
		return fmt.Sprintf("%s: http %d (error %d)", e.Service, e.Code, e.Detail)
	}
	return fmt.Sprintf("%s: http %d", e.Service, e.Code)
}

func do(ctx context.Context, service, method, url string, body io.Reader, prepare func(*http.Request)) ([]byte, error) {
	req, err := http.NewRequestWithContext(ctx, method, url, body)
	if err != nil {
		return nil, fmt.Errorf("%s: invalid request", service)
	}
	prepare(req)
	res, err := client.Do(req)
	if err != nil {
		return nil, fmt.Errorf("%s: request failed", service)
	}
	defer func() { _ = res.Body.Close() }()
	out, err := io.ReadAll(io.LimitReader(res.Body, maxResponse))
	if err != nil {
		return nil, fmt.Errorf("%s: reading answer failed", service)
	}
	if res.StatusCode >= 300 {
		var e struct {
			Code int `json:"code"`
		}
		_ = json.Unmarshal(out, &e) // the code is optional
		return nil, &StatusError{Service: service, Code: res.StatusCode, Detail: e.Code}
	}
	return out, nil
}

func or(v, fallback string) string {
	if v != "" {
		return v
	}
	return fallback
}
