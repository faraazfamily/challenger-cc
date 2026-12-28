package server

import (
	"net/http"
	"strconv"
	"strings"

	"github.com/gin-gonic/gin"
)

// The website's address: the sitemap is served to search engines through it (vercel.json).
const siteURL = "https://challenger-cc.vercel.app"

var sitemapPages = []string{"/", "/players", "/matches", "/leaderboard", "/records", "/awards", "/tournaments", "/compare", "/ask"}

func buildSitemap(playerIDs, matchIDs []int) string {
	var b strings.Builder
	b.WriteString(`<?xml version="1.0" encoding="UTF-8"?>` + "\n")
	b.WriteString(`<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">` + "\n")
	add := func(path string) { b.WriteString("  <url><loc>" + siteURL + path + "</loc></url>\n") }
	for _, p := range sitemapPages {
		add(p)
	}
	for _, id := range playerIDs {
		add("/players/" + strconv.Itoa(id))
	}
	for _, id := range matchIDs {
		add("/matches/" + strconv.Itoa(id))
	}
	b.WriteString("</urlset>\n")
	return b.String()
}

func (s *Server) sitemapIDs(query string) ([]int, error) {
	rows, err := s.DB.Query(query)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var ids []int
	for rows.Next() {
		var id int
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		ids = append(ids, id)
	}
	return ids, rows.Err()
}

// GetSitemap lists every public page, so new players and matches are found without a redeploy.
func (s *Server) GetSitemap(c *gin.Context) {
	players, err := s.sitemapIDs(`SELECT id FROM fn_players_with_totals()`)
	if err != nil {
		c.String(http.StatusInternalServerError, "Failed to build the sitemap")
		return
	}
	matches, err := s.sitemapIDs(`SELECT id FROM fn_matches()`)
	if err != nil {
		c.String(http.StatusInternalServerError, "Failed to build the sitemap")
		return
	}
	c.Header("Cache-Control", "public, max-age=3600")
	c.Data(http.StatusOK, "application/xml; charset=utf-8", []byte(buildSitemap(players, matches)))
}
