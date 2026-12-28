package server

import "testing"

func TestVercelOrigins(t *testing.T) {
	for origin, want := range map[string]bool{
		"https://challenger-cc.vercel.app":        true,
		"https://challengers-scorer.vercel.app":   true, // old address, still in use
		"https://scoremaidan.vercel.app":          true,
		"https://cricketscorerapp.vercel.app":     true,
		"https://scoremaidan-x.vercel.app":        false,
		"https://scoremaidan.vercel.app.evil.com": false,
		"http://scoremaidan.vercel.app":           false,
	} {
		if got := vercelOrigin.MatchString(origin); got != want {
			t.Errorf("%s = %v, want %v", origin, got, want)
		}
	}
}
