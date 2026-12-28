package server

import (
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
)

func TestAIEnvKeepsSecretsOut(t *testing.T) {
	got := strings.Join(aiEnv([]string{"DATABASE_URL=postgres://x", "JWT_SECRET=s", "ANTHROPIC_API_KEY=k", "Path=/bin"}, "8080"), "\n")
	if strings.Contains(got, "postgres") || strings.Contains(got, "JWT") {
		t.Fatal("the helper must not see the database address or the login secret")
	}
	for _, want := range []string{"ANTHROPIC_API_KEY=k", "Path=/bin", "AI_CLUB_API=http://127.0.0.1:8080"} {
		if !strings.Contains(got, want) {
			t.Errorf("missing %s", want)
		}
	}
}

func TestAskAI(t *testing.T) {
	gin.SetMode(gin.TestMode)
	helper := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		_, _ = w.Write([]byte(`{"answer":` + string(body) + `}`))
	}))
	oldURL, oldAsks := aiURL, aiAsks
	aiURL, aiAsks = helper.URL, newLiveLimiter(3, time.Minute)
	defer func() { aiURL, aiAsks = oldURL, oldAsks }()
	r := gin.New()
	r.POST("/api/ai", (&Server{}).AskAI)
	post := func(body string) (int, string) {
		w := httptest.NewRecorder()
		r.ServeHTTP(w, httptest.NewRequest(http.MethodPost, "/api/ai", strings.NewReader(body)))
		return w.Code, w.Body.String()
	}
	if code, body := post(`{"question":"x"}`); code != 200 || body != `{"answer":{"question":"x"}}` {
		t.Fatalf("got %d %s", code, body)
	}
	if code, _ := post(`not json`); code != 400 {
		t.Errorf("bad json: %d", code)
	}
	if code, _ := post(`"` + strings.Repeat("a", maxAIBody) + `"`); code != 400 {
		t.Errorf("too large: %d", code)
	}
	post(`{}`)
	helper.Close()
	if code, _ := post(`{}`); code != 503 {
		t.Errorf("helper gone: %d", code)
	}
	if code, _ := post(`{}`); code != 429 {
		t.Errorf("limit: %d", code)
	}
}
