package migrations

import (
	"database/sql"
	_ "embed"
	"encoding/json"
	"fmt"
	"strings"
)

//go:embed translations.txt
var translationsFile string

// Languages are the columns of translations.txt, in order.
var Languages = []string{"en", "hi", "mr", "ar", "ur"}

type translation struct {
	Key   string `json:"key"`
	Lang  string `json:"lang"`
	Value string `json:"value"`
}

func parseTranslations(text string) ([]translation, error) {
	var out []translation
	for i, line := range strings.Split(text, "\n") {
		line = strings.TrimSpace(line)
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		cols := strings.Split(line, " | ")
		if len(cols) != 1+len(Languages) {
			return nil, fmt.Errorf("translations.txt line %d: %d columns, want %d", i+1, len(cols), 1+len(Languages))
		}
		for j, lang := range Languages {
			out = append(out, translation{Key: strings.TrimSpace(cols[0]), Lang: lang, Value: strings.TrimSpace(cols[j+1])})
		}
	}
	return out, nil
}

func seedTranslations(d *sql.DB) error {
	rows, err := parseTranslations(translationsFile)
	if err != nil {
		return err
	}
	data, err := json.Marshal(rows)
	if err != nil {
		return err
	}
	_, err = d.Exec(`CALL sp_translations_seed($1)`, string(data))
	return err
}
