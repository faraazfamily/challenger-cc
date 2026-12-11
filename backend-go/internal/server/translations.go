package server

import (
	"net/http"
	"slices"

	"github.com/gin-gonic/gin"

	"challenger-cc-backend/migrations"
)

// GET /api/translations/:lang — every fixed text of the website in one language.
// ?app=scorer gives the scorer app's texts (keys k_sc_...) instead.
func (s *Server) GetTranslations(c *gin.Context) {
	lang := c.Param("lang")
	if !slices.Contains(migrations.Languages, lang) {
		c.JSON(http.StatusNotFound, gin.H{"error": "Not found"})
		return
	}
	var data []byte
	if err := s.DB.QueryRow(`SELECT fn_translations($1, $2)::text`, lang, c.Query("app") == "scorer").Scan(&data); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to load the language"})
		return
	}
	c.Data(http.StatusOK, "application/json; charset=utf-8", data)
}
