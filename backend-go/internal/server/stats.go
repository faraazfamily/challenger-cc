package server

import (
	"net/http"

	"github.com/gin-gonic/gin"
)

// GET /api/stats/team-record
func (s *Server) GetTeamRecord(c *gin.Context) {
	rows, err := s.DB.Query(`SELECT * FROM fn_team_record()`)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to fetch team record"})
		return
	}
	defer rows.Close()

	record := []gin.H{}
	for rows.Next() {
		var result string
		var count int
		if err := rows.Scan(&result, &count); err != nil {
			continue
		}
		record = append(record, gin.H{"result": result, "count": count})
	}
	c.JSON(http.StatusOK, record)
}
