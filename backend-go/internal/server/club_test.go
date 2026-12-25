package server

import (
	"strings"
	"testing"
	"time"
)

func TestCleanLink(t *testing.T) {
	good := map[string]string{
		"":                                "",
		"  https://maps.app.goo.gl/abc  ": "https://maps.app.goo.gl/abc",
		"http://example.com/a?b=1":        "http://example.com/a?b=1",
		"HTTPS://Example.com":             "https://Example.com",
	}
	for in, want := range good {
		got, ok := cleanLink(in)
		if !ok || got != want {
			t.Errorf("cleanLink(%q) = %q, %v; want %q, true", in, got, ok, want)
		}
	}
	bad := []string{
		"javascript:alert(1)", "JaVaScRiPt:alert(1)", "data:text/html,<script>1</script>", "ftp://example.com",
		"example.com", "//example.com", "https://", "https:///path", "https://a b.com", "https://a.com/\nx",
		"https://user:pw@example.com", " java\tscript:alert(1)", "https://" + strings.Repeat("a", 600) + ".com",
	}
	for _, in := range bad {
		if got, ok := cleanLink(in); ok {
			t.Errorf("cleanLink(%q) accepted as %q", in, got)
		}
	}
}

func TestCleanWhatsApp(t *testing.T) {
	good := map[string]string{
		"": "", "919812345678": "919812345678", "+91 98123-45678": "919812345678",
		"(971) 50 123 4567": "971501234567", "00919812345678": "919812345678",
	}
	for in, want := range good {
		got, ok := cleanWhatsApp(in)
		if !ok || got != want {
			t.Errorf("cleanWhatsApp(%q) = %q, %v; want %q", in, got, ok, want)
		}
	}
	for _, in := range []string{"12345", "1234567890123456", "98123x45678", "+", "call me", "9198123456789812"} {
		if got, ok := cleanWhatsApp(in); ok {
			t.Errorf("cleanWhatsApp(%q) accepted as %q", in, got)
		}
	}
}

func TestCleanClub(t *testing.T) {
	year := func(y int) *int { return &y }
	ok := clubRequest{
		Name: "  The   Challengers ", Tagline: "Play Hard.\nPlay Fair.", FoundedYear: year(2019),
		About: "Line one\r\nLine two\x00", GroundAddress: " Shivaji Park,\tMumbai ",
		MapsURL: "https://maps.app.goo.gl/x", WhatsApp: "+91 98123 45678",
	}
	got, problem := cleanClub(ok, 2026)
	if problem != "" {
		t.Fatalf("valid club refused: %s", problem)
	}
	if got.Name != "The Challengers" || got.Tagline != "Play Hard. Play Fair." || got.About != "Line one\nLine two" ||
		got.GroundAddress != "Shivaji Park, Mumbai" || got.WhatsApp != "919812345678" || *got.FoundedYear != 2019 {
		t.Errorf("not tidied: %+v", got)
	}

	// Only the name is needed; everything else may be empty.
	if got, problem := cleanClub(clubRequest{Name: "A"}, 2026); problem != "" || got.FoundedYear != nil || got.MapsURL != "" {
		t.Errorf("name-only club: %+v, %q", got, problem)
	}
	// Letters are counted, not bytes: 100 Devanagari letters fit.
	if _, problem := cleanClub(clubRequest{Name: strings.Repeat("क", 100)}, 2026); problem != "" {
		t.Errorf("100 Devanagari letters refused: %s", problem)
	}

	with := func(change func(*clubRequest)) clubRequest {
		r := ok
		change(&r)
		return r
	}
	cases := []struct {
		req  clubRequest
		want string
	}{
		{with(func(r *clubRequest) { r.Name = "   " }), errClubName},
		{with(func(r *clubRequest) { r.Name = strings.Repeat("a", 101) }), errClubName},
		{with(func(r *clubRequest) { r.Tagline = strings.Repeat("a", 121) }), errClubTagline},
		{with(func(r *clubRequest) { r.FoundedYear = year(1799) }), errClubYear},
		{with(func(r *clubRequest) { r.FoundedYear = year(2027) }), errClubYear},
		{with(func(r *clubRequest) { r.About = strings.Repeat("a", 2001) }), errClubAbout},
		{with(func(r *clubRequest) { r.GroundAddress = strings.Repeat("a", 201) }), errClubGround},
		{with(func(r *clubRequest) { r.MapsURL = "javascript:alert(1)" }), errClubURL},
		{with(func(r *clubRequest) { r.WhatsApp = "12" }), errClubWhatsApp},
	}
	for _, c := range cases {
		if _, problem := cleanClub(c.req, 2026); problem != c.want {
			t.Errorf("got %q, want %q", problem, c.want)
		}
	}
}

func TestCleanNotice(t *testing.T) {
	today := time.Date(2026, 12, 24, 15, 30, 0, 0, time.UTC)
	text, day, problem := cleanNotice("  Nets on Sunday,\n 7 am sharp  ", "2026-12-27", today)
	if problem != "" || text != "Nets on Sunday, 7 am sharp" || day.Format("2006-01-02") != "2026-12-27" {
		t.Errorf("valid notice: %q %v %q", text, day, problem)
	}
	for _, d := range []string{"2026-12-24", "2026-12-23", "2027-12-25"} { // today, yesterday (clock slack), a year ahead
		if _, _, problem := cleanNotice("x", d, today); problem != "" {
			t.Errorf("date %s refused: %s", d, problem)
		}
	}
	if _, _, problem := cleanNotice(strings.Repeat("ن", 200), "2026-12-25", today); problem != "" {
		t.Errorf("200 Arabic letters refused: %s", problem)
	}
	bad := []struct{ text, date, want string }{
		{"", "2026-12-25", errNoticeText},
		{" \n\t ", "2026-12-25", errNoticeText},
		{strings.Repeat("a", 201), "2026-12-25", errNoticeText},
		{"x", "", errNoticeDate},
		{"x", "25/12/2026", errNoticeDate},
		{"x", "2026-12-22", errNoticeDate},
		{"x", "2027-12-27", errNoticeDate},
		{"x", "2026-02-30", errNoticeDate},
	}
	for _, c := range bad {
		if _, _, problem := cleanNotice(c.text, c.date, today); problem != c.want {
			t.Errorf("cleanNotice(%q, %q) = %q, want %q", c.text, c.date, problem, c.want)
		}
	}
}

func TestCleanSponsor(t *testing.T) {
	name, link, problem := cleanSponsor("  Asad\tSports ", " https://asadsports.example/shop ")
	if problem != "" || name != "Asad Sports" || link != "https://asadsports.example/shop" {
		t.Errorf("valid sponsor: %q %q %q", name, link, problem)
	}
	if _, link, problem := cleanSponsor("A", ""); problem != "" || link != "" {
		t.Errorf("sponsor without a link refused: %q", problem)
	}
	if _, _, problem := cleanSponsor("", "https://a.com"); problem != errSponsorName {
		t.Errorf("empty name: %q", problem)
	}
	if _, _, problem := cleanSponsor(strings.Repeat("a", 61), ""); problem != errSponsorName {
		t.Errorf("long name: %q", problem)
	}
	if _, _, problem := cleanSponsor("A", "javascript:alert(1)"); problem != errClubURL {
		t.Errorf("script link: %q", problem)
	}
}

func TestLogoKind(t *testing.T) {
	png := append([]byte("\x89PNG\r\n\x1a\n"), make([]byte, 64)...)
	jpg := append([]byte{0xFF, 0xD8, 0xFF, 0xE0}, make([]byte, 64)...)
	gif := append([]byte("GIF89a"), make([]byte, 64)...)
	webp := append([]byte("RIFF\x00\x00\x00\x00WEBPVP8 "), make([]byte, 64)...)
	for want, data := range map[string][]byte{"image/png": png, "image/jpeg": jpg, "image/gif": gif, "image/webp": webp} {
		if ct, ext, problem := logoKind(data); problem != "" || ct != want || ext == "" {
			t.Errorf("%s: got %q %q %q", want, ct, ext, problem)
		}
	}
	svg := []byte(`<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>`)
	html := []byte(`<html><body>hello</body></html>`)
	bmp := append([]byte("BM"), make([]byte, 64)...)
	heic := append([]byte("\x00\x00\x00\x18ftypheic"), make([]byte, 64)...)
	for name, data := range map[string][]byte{"svg": svg, "html": html, "bmp": bmp, "heic": heic, "pdf": []byte("%PDF-1.4 ...")} {
		if _, _, problem := logoKind(data); problem != errLogoType {
			t.Errorf("%s: got %q, want the type refusal", name, problem)
		}
	}
	big := append([]byte("\x89PNG\r\n\x1a\n"), make([]byte, maxSponsorLogo)...)
	if _, _, problem := logoKind(big); problem != errLogoSize {
		t.Errorf("oversized logo: %q", problem)
	}
	if _, _, problem := logoKind(big[:maxSponsorLogo]); problem != "" {
		t.Errorf("a logo of exactly 300 KB refused: %q", problem)
	}
}
