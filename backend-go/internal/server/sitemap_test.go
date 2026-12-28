package server

import (
	"encoding/xml"
	"strings"
	"testing"
)

func TestBuildSitemap(t *testing.T) {
	out := buildSitemap([]int{4}, []int{5})
	var set struct {
		URLs []struct {
			Loc string `xml:"loc"`
		} `xml:"url"`
	}
	if err := xml.Unmarshal([]byte(out), &set); err != nil {
		t.Fatal(err)
	}
	if len(set.URLs) != len(sitemapPages)+2 {
		t.Fatalf("%d urls", len(set.URLs))
	}
	for _, want := range []string{"/players/4<", "/matches/5<"} {
		if !strings.Contains(out, siteURL+want) {
			t.Errorf("missing %s", want)
		}
	}
}
