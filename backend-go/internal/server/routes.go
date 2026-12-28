package server

import (
	"github.com/gin-gonic/gin"
	"net/http"

	"challenger-cc-backend/internal/middleware"
)

// RegisterRoutes wires every endpoint to its handler. Route paths match the
// React frontend's api.js exactly, so the frontend needs zero changes.
func (s *Server) RegisterRoutes(r *gin.Engine) {
	auth := middleware.RequireAuth(s.JWTSecret, s.SessionValid)
	r.Use(ValidIDs())

	// Health check for the host / uptime monitor. Deliberately does NOT touch the
	// database, so pinging it never wakes (or bills) the serverless Postgres.
	r.GET("/api/health", func(c *gin.Context) { c.JSON(http.StatusOK, gin.H{"status": "ok"}) })

	// A second check that DOES touch the database, so an uptime monitor can
	// keep Neon's free database from auto-suspending too.
	r.GET("/api/health/db", func(c *gin.Context) {
		if err := s.DB.Ping(); err != nil {
			c.JSON(http.StatusServiceUnavailable, gin.H{"status": "db unreachable"})
			return
		}
		c.JSON(http.StatusOK, gin.H{"status": "ok"})
	})

	// Uploaded photos / PDFs (stored in Postgres, see files.go)
	r.GET("/uploads/:name", s.ServeUpload)

	r.POST("/api/auth/login", s.Login)
	r.PUT("/api/auth/credentials", auth, s.ChangeCredentials)

	r.GET("/api/translations/:lang", s.GetTranslations)

	r.GET("/api/sitemap.xml", s.GetSitemap)

	r.GET("/api/team", s.GetTeam)
	r.PUT("/api/team", auth, s.UpdateTeam)

	// Club desk (club.go): details, home-page notices and sponsors
	r.GET("/api/club", s.GetClub)
	r.PUT("/api/club", auth, s.UpdateClub)
	r.GET("/api/club/notices", auth, s.GetClubNotices)
	r.POST("/api/club/notices", auth, s.CreateClubNotice)
	r.DELETE("/api/club/notices/:id", auth, s.DeleteClubNotice)
	r.POST("/api/club/sponsors", auth, s.CreateClubSponsor)
	r.PUT("/api/club/sponsors/:id", auth, s.UpdateClubSponsor)
	r.DELETE("/api/club/sponsors/:id", auth, s.DeleteClubSponsor)

	// Live score link (live.go): the scorer app pushes with the club code + a per-match token
	r.GET("/api/live", s.GetLiveMatches)
	r.GET("/api/live/:id", s.GetLiveMatch)
	r.POST("/api/live", s.StartLiveMatch)
	r.PUT("/api/live/:id", s.PushLiveMatch)
	r.POST("/api/live/:id/end", s.EndLiveMatch)
	r.DELETE("/api/live/:id", auth, s.DeleteLiveMatch)
	r.POST("/api/ai", s.AskAI)
	r.GET("/api/live-admin", auth, s.GetLiveAdmin)
	r.PUT("/api/live-admin/code", auth, s.SetLiveCode)

	r.GET("/api/players", s.GetPlayers)
	r.GET("/api/players/:id", s.GetPlayer)
	r.POST("/api/players", auth, s.CreatePlayer)
	r.PUT("/api/players/:id", auth, s.UpdatePlayer)
	r.DELETE("/api/players/:id", auth, s.DeletePlayer)

	r.GET("/api/tournaments", s.GetTournaments)
	r.POST("/api/tournaments", auth, s.CreateTournament)
	r.PUT("/api/tournaments/:id", auth, s.UpdateTournament)
	r.DELETE("/api/tournaments/:id", auth, s.DeleteTournament)

	// Tournament points table (tournament_table.go): other teams, points rules, other results
	r.GET("/api/tournament-tables", s.GetTournamentTables)
	r.GET("/api/tournaments/:id/table", s.GetTournamentTable)
	r.PUT("/api/tournaments/:id/table-settings", auth, s.SaveTournamentTableSettings)
	r.POST("/api/tournaments/:id/teams", auth, s.CreateTournamentTeam)
	r.PUT("/api/tournament-teams/:id", auth, s.RenameTournamentTeam)
	r.DELETE("/api/tournament-teams/:id", auth, s.DeleteTournamentTeam)
	r.POST("/api/tournament-teams/:id/aliases", auth, s.CreateTournamentTeamAlias)
	r.DELETE("/api/tournament-aliases/:id", auth, s.DeleteTournamentTeamAlias)
	r.POST("/api/tournaments/:id/results", auth, s.CreateTournamentResult)
	r.PUT("/api/tournament-results/:id", auth, s.UpdateTournamentResult)
	r.DELETE("/api/tournament-results/:id", auth, s.DeleteTournamentResult)

	r.GET("/api/matches", s.GetMatches)
	r.GET("/api/matches/:id", s.GetMatch)
	r.POST("/api/matches", auth, s.CreateMatch)
	r.PUT("/api/matches/:id", auth, s.UpdateMatch)
	r.DELETE("/api/matches/:id", auth, s.DeleteMatch)
	r.PUT("/api/matches/:id/in-records", auth, s.SetMatchInRecords)
	r.PUT("/api/matches/:id/stats", auth, s.SaveMatchStats)

	// Who is coming? (availability.go): the public PUT has no login on purpose, see the note there
	r.GET("/api/availability", s.GetAvailabilitySummary)
	r.GET("/api/matches/:id/availability", s.GetAvailability)
	r.PUT("/api/matches/:id/availability", s.SetAvailability)
	r.PUT("/api/matches/:id/availability/admin", auth, s.AdminSetAvailability)

	r.POST("/api/scorecards/upload", auth, s.ImportScorecard)
	r.POST("/api/scorecards/reread", auth, s.RereadScorecards)
	r.POST("/api/scorecards/:matchId/upload", auth, s.UploadScorecard)
	r.GET("/api/scorecards/:matchId", s.GetScorecards)

	r.GET("/api/stats/leaderboard", s.GetLeaderboard)
	r.GET("/api/stats/team-record", s.GetTeamRecord)
	r.GET("/api/stats/milestones", s.GetMilestones)
	r.GET("/api/stats/records", s.GetRecords)
	r.GET("/api/stats/mvp", s.GetMvp)
	r.GET("/api/stats/ratings", s.GetRatings)
	r.GET("/api/stats/awards", s.GetAwards)
}
