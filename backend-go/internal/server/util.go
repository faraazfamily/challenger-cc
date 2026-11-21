package server

import (
	"database/sql"
	"math"
	"os"
)

// Small helpers to convert Postgres NULL-able scan targets into clean JSON
// values (nil instead of {"Valid": false, "String": ""}).

func nullableString(s sql.NullString) interface{} {
	if s.Valid {
		return s.String
	}
	return nil
}

func nullableInt(i sql.NullInt32) interface{} {
	if i.Valid {
		return i.Int32
	}
	return nil
}

func nullableDate(t sql.NullTime) interface{} {
	if t.Valid {
		return t.Time.Format("2006-01-02")
	}
	return nil
}

// nullify converts an empty form/JSON string into a real SQL NULL on insert/update.
func nullify(s string) interface{} {
	if s == "" || s == "null" || s == "undefined" {
		return nil
	}
	return s
}

func writeFile(path string, data []byte) error {
	return os.WriteFile(path, data, 0644)
}

// Overs are written in cricket notation: 8.5 is 8 overs and 5 balls (53 balls), not 8 and a half.
func oversToBalls(o float64) int {
	whole := math.Floor(o)
	return int(whole)*6 + int(math.Round((o-whole)*10))
}

func ballsToOvers(b int) float64 {
	return float64(b/6) + float64(b%6)/10
}

// addOvers adds two spells, carrying 6 balls into an over.
func addOvers(a, b float64) float64 {
	return ballsToOvers(oversToBalls(a) + oversToBalls(b))
}
