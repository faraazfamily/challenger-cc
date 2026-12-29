package server

// The AI helper is a small Python program (backend-go/ai) that runs next to this server and
// answers only to it. This file starts it, keeps it running, and guards the public route.

import (
	"bytes"
	"encoding/json"
	"io"
	"log"
	"net/http"
	"os"
	"os/exec"
	"runtime"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
)

const (
	aiPort    = "5055"
	maxAIBody = 400_000
)

var (
	aiURL    = "http://127.0.0.1:" + aiPort
	aiClient = &http.Client{Timeout: 30 * time.Second}
	aiAsks   = newLiveLimiter(15, 10*time.Minute) // questions per address
	aiMinute = newLiveLimiter(12, time.Minute)    // questions from everyone together: the model's free plan is small
	aiDay    = newLiveLimiter(1000, 24*time.Hour)
	aiSlots  = make(chan struct{}, 6) // questions being answered at the same time
)

// aiEnv is all the Python side gets to see: never the database address or the login secret.
func aiEnv(all []string, port string) []string {
	keep := map[string]bool{
		"PATH": true, "HOME": true, "LANG": true, "SYSTEMROOT": true, "TEMP": true, "TMP": true, "USERPROFILE": true, "APPDATA": true,
		"AI_KEY": true, "AI_URL": true, "AI_MODEL": true, // the language model that does the talking (ai/talk.py)
	}
	out := []string{"AI_CHILD=1", "AI_PORT=" + aiPort, "AI_CLUB_API=http://127.0.0.1:" + port, "PYTHONUNBUFFERED=1", "PYTHONDONTWRITEBYTECODE=1", "PYTHONUTF8=1"}
	for _, kv := range all {
		name, _, _ := strings.Cut(kv, "=")
		if keep[strings.ToUpper(name)] {
			out = append(out, kv)
		}
	}
	return out
}

// RunAI keeps the Python helper running. It never stops the API: without Python the AI answers
// "not available" and everything else works as before.
func RunAI(port string) {
	python := os.Getenv("AI_PYTHON")
	if python == "" {
		python = "python3"
		if runtime.GOOS == "windows" {
			python = "python"
		}
	}
	wait := 2 * time.Second
	for {
		started := time.Now()
		cmd := exec.Command(python, "ai/app.py")
		cmd.Env = aiEnv(os.Environ(), port)
		cmd.Stdout, cmd.Stderr = os.Stdout, os.Stderr
		stdin, err := cmd.StdinPipe() // closed when this server ends: the helper then ends too
		if err == nil {
			err = cmd.Run()
			_ = stdin.Close()
		}
		log.Printf("ai helper stopped: %v", err)
		if time.Since(started) > time.Minute {
			wait = 2 * time.Second
		}
		time.Sleep(wait)
		if wait < 5*time.Minute {
			wait *= 2
		}
	}
}

// AskAI: POST /api/ai { app, lang, question, tables, info, history, previous }. Public, so: a size limit,
// a limit per address, and only a few at the same time. The Python side checks the contents.
func (s *Server) AskAI(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	raw, err := io.ReadAll(io.LimitReader(c.Request.Body, maxAIBody+1))
	if err != nil || len(raw) > maxAIBody || !json.Valid(raw) {
		c.JSON(http.StatusBadRequest, gin.H{"error": "bad"})
		return
	}
	if !aiAsks.take(c.ClientIP()) || !aiMinute.take(liveEveryone) || !aiDay.take(liveEveryone) {
		c.JSON(http.StatusTooManyRequests, gin.H{"error": "wait"})
		return
	}
	select {
	case aiSlots <- struct{}{}:
		defer func() { <-aiSlots }()
	default:
		c.JSON(http.StatusServiceUnavailable, gin.H{"error": "busy"})
		return
	}
	req, err := http.NewRequestWithContext(c.Request.Context(), http.MethodPost, aiURL+"/ask", bytes.NewReader(raw))
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "off"})
		return
	}
	req.Header.Set("Content-Type", "application/json")
	res, err := aiClient.Do(req)
	if err != nil {
		c.JSON(http.StatusServiceUnavailable, gin.H{"error": "off"})
		return
	}
	defer res.Body.Close()
	body, err := io.ReadAll(io.LimitReader(res.Body, 4<<20))
	if err != nil {
		c.JSON(http.StatusBadGateway, gin.H{"error": "off"})
		return
	}
	c.Data(res.StatusCode, "application/json; charset=utf-8", body)
}
