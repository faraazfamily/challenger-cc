package server

import (
	"strings"

	"github.com/gin-gonic/gin"

	"challenger-cc-backend/internal/pdfparser"
)

// unmatchedRows is the other half of squadRows: the scorecard lines the import did NOT save,
// because the name on them is not exactly a squad name (a guest, the other side, or a squad
// player spelled differently). The upload answers with them so the admin can pick the right
// player in the match editor instead of the line being dropped without a word.
func unmatchedRows(result *pdfparser.ParseResult, squadNames []string) []gin.H {
	out := []gin.H{}
	for _, row := range result.SuggestedBatting {
		if _, _, matched := pdfparser.SquadBatsman(row, squadNames); matched {
			continue
		}
		how := strings.TrimSpace(row.HowOut)
		if row.NotOut && strings.EqualFold(how, "not out") {
			how = "Not Out"
		}
		out = append(out, gin.H{
			"kind": "batting", "name": row.Name, "innings": row.Innings, "runs": row.Runs, "balls": row.BallsFaced,
			"fours": row.Fours, "sixes": row.Sixes, "not_out": row.NotOut, "dismissal": clip(how, 50),
		})
	}
	for _, row := range result.SuggestedBowling {
		if _, matched := pdfparser.SquadName(row.Name, squadNames); matched {
			continue
		}
		out = append(out, gin.H{
			"kind": "bowling", "name": row.Name, "innings": row.Innings, "overs": row.Overs,
			"maidens": row.Maidens, "runs_conceded": row.RunsConceded, "wickets": row.Wickets,
		})
	}
	return out
}
