package main

import (
	"encoding/base64"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"

	"annoti/internal/localres"
)

// /local/ 由中间件旁路到本地资源端点，其余请求交还 Wails 默认资源处理器。
func TestLocalResMiddlewareRoutesLocalAndFallsThrough(t *testing.T) {
	dir := t.TempDir()
	img := filepath.Join(dir, "sample.png")
	if err := os.WriteFile(img, []byte("fake-png"), 0o644); err != nil {
		t.Fatal(err)
	}
	token := base64.RawURLEncoding.EncodeToString([]byte(img))

	nextHit := 0
	handler := localResMiddleware(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		nextHit++
		_, _ = w.Write([]byte("asset"))
	}))

	t.Run("local resource served", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodGet, localres.Prefix+token, nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, want 200", rec.Code)
		}
		body, _ := io.ReadAll(rec.Body)
		if string(body) != "fake-png" {
			t.Fatalf("body = %q", body)
		}
		if nextHit != 0 {
			t.Fatalf("fallthrough handler called %d times", nextHit)
		}
	})

	t.Run("invalid local token rejected", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodGet, localres.Prefix+"not-a-path", nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		if rec.Code == http.StatusOK {
			t.Fatalf("invalid token should not be served")
		}
		if nextHit != 0 {
			t.Fatalf("fallthrough handler called %d times", nextHit)
		}
	})

	t.Run("other paths fall through", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodGet, "/index.html", nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		if rec.Code != http.StatusOK || rec.Body.String() != "asset" {
			t.Fatalf("status=%d body=%q", rec.Code, rec.Body.String())
		}
		if nextHit != 1 {
			t.Fatalf("nextHit = %d, want 1", nextHit)
		}
	})
}
