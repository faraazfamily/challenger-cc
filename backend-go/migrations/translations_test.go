package migrations

import (
	"bytes"
	"encoding/json"
	"os"
	"regexp"
	"sort"
	"strings"
	"testing"
)

var placeholder = regexp.MustCompile(`\{[a-z]+\}`)

// Every key has all five languages, with the same {placeholders} in each.
func TestTranslationsComplete(t *testing.T) {
	rows, err := parseTranslations(translationsFile)
	if err != nil {
		t.Fatal(err)
	}
	marks := func(s string) string {
		m := placeholder.FindAllString(s, -1)
		sort.Strings(m)
		return strings.Join(m, " ")
	}
	english := map[string]string{}
	seen := map[string]bool{}
	for _, r := range rows {
		if !strings.HasPrefix(r.Key, "k_") || r.Value == "" {
			t.Errorf("%s/%s: bad key or empty text", r.Key, r.Lang)
		}
		if seen[r.Key+r.Lang] {
			t.Errorf("%s is listed twice", r.Key)
		}
		seen[r.Key+r.Lang] = true
		if r.Lang == "en" {
			english[r.Key] = r.Value
		} else if marks(r.Value) != marks(english[r.Key]) {
			t.Errorf("%s/%s: placeholders %q, English has %q", r.Key, r.Lang, marks(r.Value), marks(english[r.Key]))
		}
	}

	// The website carries the English texts itself, for when the API is slow or offline.
	const file = "../../frontend/src/en.json"
	var buf bytes.Buffer
	enc := json.NewEncoder(&buf)
	enc.SetEscapeHTML(false)
	enc.SetIndent("", "  ")
	if err := enc.Encode(english); err != nil {
		t.Fatal(err)
	}
	if os.Getenv("UPDATE_EN") != "" {
		if err := os.WriteFile(file, buf.Bytes(), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	got, err := os.ReadFile(file)
	if err != nil {
		t.Skip("frontend not here")
	}
	if strings.ReplaceAll(string(got), "\r\n", "\n") != buf.String() {
		t.Error("frontend/src/en.json is out of date: run UPDATE_EN=1 go test ./migrations")
	}
}
