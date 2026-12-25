package server

import (
	"database/sql"
	"io"
	"mime/multipart"
	"net/http"
	"net/url"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/gin-gonic/gin"
)

// Club desk: the club's own details, home-page notices and sponsors. Everything the public
// pages need comes in one small answer (GET /api/club); the rest is admin only.
// Every refusal is a fixed English sentence that is also in translations.txt, so the website
// can show it in the visitor's language.

const (
	maxClubName     = 100
	maxClubTagline  = 120
	maxClubAbout    = 2000
	maxClubGround   = 200
	maxClubURL      = 500
	maxNoticeLen    = 200
	maxSponsorName  = 60
	maxSponsors     = 8
	maxSponsorLogo  = 300 << 10
	firstClubYear   = 1800
	noticeMaxAhead  = 366 // days
	errClubName     = "Enter the club name (up to 100 letters)."
	errClubTagline  = "The tagline is too long (up to 120 letters)."
	errClubYear     = "The founded year must be between 1800 and this year."
	errClubAbout    = "The About text is too long (up to 2000 letters)."
	errClubGround   = "The ground address is too long (up to 200 letters)."
	errClubURL      = "The link must start with http:// or https://."
	errClubWhatsApp = "Enter the WhatsApp number with country code, digits only (8 to 15 digits)."
	errNoticeText   = "Write the notice (up to 200 letters)."
	errNoticeDate   = "Choose the last day to show the notice: today or later, within one year."
	errNoticeFull   = "There are already 10 notices. Delete an old one first."
	errSponsorName  = "Enter the sponsor name (up to 60 letters)."
	errSponsorFull  = "There are already 8 sponsors. Remove one first."
	errLogoSize     = "The logo is too large (up to 300 KB)."
	errLogoType     = "The logo must be a JPG, PNG, WebP or GIF picture."
	errClubSave     = "Could not save. Please try again."
)

type clubRequest struct {
	Name          string `json:"name"`
	Tagline       string `json:"tagline"`
	FoundedYear   *int   `json:"founded_year"`
	About         string `json:"about"`
	GroundAddress string `json:"ground_address"`
	MapsURL       string `json:"maps_url"`
	WhatsApp      string `json:"whatsapp"`
}

// oneLine trims the text and turns line breaks, tabs and other control characters into spaces.
func oneLine(s string) string {
	s = strings.Map(func(r rune) rune {
		if unicode.IsControl(r) {
			return ' '
		}
		return r
	}, s)
	return strings.Join(strings.Fields(s), " ")
}

// cleanText is for the About text: line breaks stay, other control characters go.
func cleanText(s string) string {
	s = strings.ReplaceAll(s, "\r\n", "\n")
	s = strings.Map(func(r rune) rune {
		if r != '\n' && unicode.IsControl(r) {
			return -1
		}
		return r
	}, s)
	return strings.TrimSpace(s)
}

// cleanLink accepts only a full http or https address. Empty stays empty (the link is optional).
func cleanLink(raw string) (string, bool) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return "", true
	}
	if len(raw) > maxClubURL || strings.IndexFunc(raw, func(r rune) bool { return unicode.IsControl(r) || unicode.IsSpace(r) }) >= 0 {
		return "", false
	}
	u, err := url.Parse(raw)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" || u.User != nil {
		return "", false
	}
	return u.String(), true
}

// cleanWhatsApp keeps the digits of a phone number written as "+91 98123-45678".
func cleanWhatsApp(raw string) (string, bool) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return "", true
	}
	raw = strings.TrimPrefix(raw, "+")
	var digits strings.Builder
	for _, r := range raw {
		switch {
		case r >= '0' && r <= '9':
			digits.WriteRune(r)
		case r == ' ' || r == '-' || r == '(' || r == ')':
		default:
			return "", false
		}
	}
	d := strings.TrimLeft(digits.String(), "0") // "0091..." is the same number as "91..."
	if len(d) < 8 || len(d) > 15 {
		return "", false
	}
	return d, true
}

// cleanClub checks the club details and returns them tidied, or the sentence to show.
func cleanClub(req clubRequest, thisYear int) (clubRequest, string) {
	out := clubRequest{
		Name:          oneLine(req.Name),
		Tagline:       oneLine(req.Tagline),
		About:         cleanText(req.About),
		GroundAddress: oneLine(req.GroundAddress),
	}
	if out.Name == "" || utf8.RuneCountInString(out.Name) > maxClubName {
		return out, errClubName
	}
	if utf8.RuneCountInString(out.Tagline) > maxClubTagline {
		return out, errClubTagline
	}
	if req.FoundedYear != nil {
		if *req.FoundedYear < firstClubYear || *req.FoundedYear > thisYear {
			return out, errClubYear
		}
		y := *req.FoundedYear
		out.FoundedYear = &y
	}
	if utf8.RuneCountInString(out.About) > maxClubAbout {
		return out, errClubAbout
	}
	if utf8.RuneCountInString(out.GroundAddress) > maxClubGround {
		return out, errClubGround
	}
	var ok bool
	if out.MapsURL, ok = cleanLink(req.MapsURL); !ok {
		return out, errClubURL
	}
	if out.WhatsApp, ok = cleanWhatsApp(req.WhatsApp); !ok {
		return out, errClubWhatsApp
	}
	return out, ""
}

// cleanNotice checks a notice and its last day. Yesterday is let through because the server
// clock (UTC) can be a day behind or ahead of the admin's phone.
func cleanNotice(text, endsOn string, today time.Time) (string, time.Time, string) {
	text = oneLine(text)
	if text == "" || utf8.RuneCountInString(text) > maxNoticeLen {
		return "", time.Time{}, errNoticeText
	}
	day, err := time.Parse("2006-01-02", strings.TrimSpace(endsOn))
	if err != nil {
		return "", time.Time{}, errNoticeDate
	}
	today = time.Date(today.Year(), today.Month(), today.Day(), 0, 0, 0, 0, time.UTC)
	if day.Before(today.AddDate(0, 0, -1)) || day.After(today.AddDate(0, 0, noticeMaxAhead)) {
		return "", time.Time{}, errNoticeDate
	}
	return text, day, ""
}

// cleanSponsor checks a sponsor's name and optional website link.
func cleanSponsor(name, link string) (string, string, string) {
	name = oneLine(name)
	if name == "" || utf8.RuneCountInString(name) > maxSponsorName {
		return "", "", errSponsorName
	}
	link, ok := cleanLink(link)
	if !ok {
		return "", "", errClubURL
	}
	return name, link, ""
}

// logoKind allows the picture formats every browser shows. The real type is read from the
// first bytes, never from the file name.
func logoKind(data []byte) (contentType, ext, problem string) {
	if len(data) > maxSponsorLogo {
		return "", "", errLogoSize
	}
	ct, ext, ok := imageKind(data)
	if !ok || (ct != "image/jpeg" && ct != "image/png" && ct != "image/webp" && ct != "image/gif") {
		return "", "", errLogoType
	}
	return ct, ext, ""
}

// readLogo reads the optional "logo" file of a sponsor form. data is nil when none was sent.
func readLogo(fh *multipart.FileHeader) (data []byte, contentType, ext, problem string) {
	if fh == nil {
		return nil, "", "", ""
	}
	if fh.Size > maxSponsorLogo {
		return nil, "", "", errLogoSize
	}
	f, err := fh.Open()
	if err != nil {
		return nil, "", "", errLogoType
	}
	defer f.Close()
	data, err = io.ReadAll(io.LimitReader(f, maxSponsorLogo+1))
	if err != nil || len(data) == 0 {
		return nil, "", "", errLogoType
	}
	contentType, ext, problem = logoKind(data)
	if problem != "" {
		return nil, "", "", problem
	}
	return data, contentType, ext, ""
}

func (s *Server) clubNotices(active bool) ([]gin.H, error) {
	rows, err := s.DB.Query(`SELECT * FROM fn_club_notices($1)`, active)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	list := []gin.H{}
	for rows.Next() {
		var id int
		var body string
		var ends time.Time
		if err := rows.Scan(&id, &body, &ends); err != nil {
			return nil, err
		}
		list = append(list, gin.H{"id": id, "text": body, "ends_on": ends.Format("2006-01-02")})
	}
	return list, rows.Err()
}

func (s *Server) clubSponsors() ([]gin.H, error) {
	rows, err := s.DB.Query(`SELECT * FROM fn_club_sponsors()`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	list := []gin.H{}
	for rows.Next() {
		var id int
		var name string
		var link, logo sql.NullString
		if err := rows.Scan(&id, &name, &link, &logo); err != nil {
			return nil, err
		}
		list = append(list, gin.H{"id": id, "name": name, "url": nullableString(link), "logo_url": nullableString(logo)})
	}
	return list, rows.Err()
}

// GET /api/club: club details, the notices to show now and the sponsors.
// A field the admin never filled is null, and the website keeps its built-in wording for it.
func (s *Server) GetClub(c *gin.Context) {
	var name, tagline, about, ground, maps, whatsapp sql.NullString
	var founded sql.NullInt32
	if err := s.DB.QueryRow(`SELECT * FROM fn_club()`).Scan(&name, &tagline, &founded, &about, &ground, &maps, &whatsapp); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to fetch team info"})
		return
	}
	notices, err := s.clubNotices(true)
	if err != nil {
		notices = []gin.H{} // the page is still worth showing without them
	}
	sponsors, err := s.clubSponsors()
	if err != nil {
		sponsors = []gin.H{}
	}
	c.JSON(http.StatusOK, gin.H{
		"name": nullableString(name), "tagline": nullableString(tagline), "founded_year": nullableInt(founded),
		"about": nullableString(about), "ground_address": nullableString(ground),
		"maps_url": nullableString(maps), "whatsapp": nullableString(whatsapp),
		"notices": notices, "sponsors": sponsors,
	})
}

// PUT /api/club (admin only)
func (s *Server) UpdateClub(c *gin.Context) {
	var req clubRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": errClubName})
		return
	}
	clean, problem := cleanClub(req, time.Now().Year()+1) // +1: the server clock may still be in last year
	if problem != "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": problem})
		return
	}
	if _, err := s.DB.Exec(`CALL sp_club_save($1, $2, $3, $4, $5, $6, $7)`,
		clean.Name, nullify(clean.Tagline), clean.FoundedYear, nullify(clean.About),
		nullify(clean.GroundAddress), nullify(clean.MapsURL), nullify(clean.WhatsApp)); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": errClubSave})
		return
	}
	s.GetClub(c)
}

// GET /api/club/notices (admin only): every stored notice, ended ones too.
func (s *Server) GetClubNotices(c *gin.Context) {
	list, err := s.clubNotices(false)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Request failed"})
		return
	}
	c.JSON(http.StatusOK, list)
}

// POST /api/club/notices (admin only)
func (s *Server) CreateClubNotice(c *gin.Context) {
	var req struct {
		Text   string `json:"text"`
		EndsOn string `json:"ends_on"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": errNoticeText})
		return
	}
	text, day, problem := cleanNotice(req.Text, req.EndsOn, time.Now().UTC())
	if problem != "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": problem})
		return
	}
	var id int
	if err := s.DB.QueryRow(`CALL sp_club_notice_create($1, $2, 0)`, text, day.Format("2006-01-02")).Scan(&id); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": errClubSave})
		return
	}
	if id == 0 {
		c.JSON(http.StatusConflict, gin.H{"error": errNoticeFull})
		return
	}
	c.JSON(http.StatusCreated, gin.H{"id": id, "text": text, "ends_on": day.Format("2006-01-02")})
}

// DELETE /api/club/notices/:id (admin only)
func (s *Server) DeleteClubNotice(c *gin.Context) {
	var affected int
	if err := s.DB.QueryRow(`CALL sp_club_notice_delete($1, 0)`, c.Param("id")).Scan(&affected); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": errClubSave})
		return
	}
	if affected == 0 {
		c.JSON(http.StatusNotFound, gin.H{"error": "Not found"})
		return
	}
	c.JSON(http.StatusOK, gin.H{"success": true})
}

// sponsorForm reads and checks the fields both sponsor writes share. ok=false: already answered.
func sponsorForm(c *gin.Context) (name, link string, logo []byte, contentType, ext string, ok bool) {
	name, link, problem := cleanSponsor(c.PostForm("name"), c.PostForm("url"))
	if problem == "" {
		fh, _ := c.FormFile("logo")
		logo, contentType, ext, problem = readLogo(fh)
	}
	if problem != "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": problem})
		return "", "", nil, "", "", false
	}
	return name, link, logo, contentType, ext, true
}

// POST /api/club/sponsors (admin only, multipart: name, url, optional "logo" file)
func (s *Server) CreateClubSponsor(c *gin.Context) {
	name, link, logo, contentType, ext, ok := sponsorForm(c)
	if !ok {
		return
	}
	// Count before storing the picture, so a refused sponsor leaves no file behind.
	existing, err := s.clubSponsors()
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": errClubSave})
		return
	}
	if len(existing) >= maxSponsors {
		c.JSON(http.StatusConflict, gin.H{"error": errSponsorFull})
		return
	}
	logoURL := ""
	if logo != nil {
		if logoURL, err = s.storeFile(ext, contentType, logo); err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": errClubSave})
			return
		}
	}
	var id int
	err = s.DB.QueryRow(`CALL sp_club_sponsor_create($1, $2, $3, 0)`, name, nullify(link), nullify(logoURL)).Scan(&id)
	if err != nil || id == 0 {
		if logoURL != "" {
			_, _ = s.DB.Exec(`CALL sp_club_file_delete($1)`, logoURL)
		}
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": errClubSave})
			return
		}
		c.JSON(http.StatusConflict, gin.H{"error": errSponsorFull})
		return
	}
	c.JSON(http.StatusCreated, gin.H{"id": id, "name": name, "url": nullify(link), "logo_url": nullify(logoURL)})
}

// PUT /api/club/sponsors/:id (admin only, multipart: name, url, optional "logo" file,
// remove_logo=1 to take the logo away). Without a new file the logo stays.
func (s *Server) UpdateClubSponsor(c *gin.Context) {
	name, link, logo, contentType, ext, ok := sponsorForm(c)
	if !ok {
		return
	}
	logoURL := ""
	if logo != nil {
		var err error
		if logoURL, err = s.storeFile(ext, contentType, logo); err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": errClubSave})
			return
		}
	}
	var affected int
	err := s.DB.QueryRow(`CALL sp_club_sponsor_update($1, $2, $3, $4, $5, 0)`,
		c.Param("id"), name, nullify(link), nullify(logoURL), c.PostForm("remove_logo") == "1").Scan(&affected)
	if err != nil || affected == 0 {
		if logoURL != "" {
			_, _ = s.DB.Exec(`CALL sp_club_file_delete($1)`, logoURL)
		}
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": errClubSave})
			return
		}
		c.JSON(http.StatusNotFound, gin.H{"error": "Not found"})
		return
	}
	c.JSON(http.StatusOK, gin.H{"success": true})
}

// DELETE /api/club/sponsors/:id (admin only): the logo file goes with it.
func (s *Server) DeleteClubSponsor(c *gin.Context) {
	var affected int
	if err := s.DB.QueryRow(`CALL sp_club_sponsor_delete($1, 0)`, c.Param("id")).Scan(&affected); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": errClubSave})
		return
	}
	if affected == 0 {
		c.JSON(http.StatusNotFound, gin.H{"error": "Not found"})
		return
	}
	c.JSON(http.StatusOK, gin.H{"success": true})
}
