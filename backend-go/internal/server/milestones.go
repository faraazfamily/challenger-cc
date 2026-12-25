package server

import (
	"net/http"
	"sort"

	"github.com/gin-gonic/gin"
)

// Milestone watch (home page). A milestone is a round career number: 250 runs, 25 wickets...

type milestoneKind struct {
	name  string
	steps []int
}

// The order here is also the order "just reached" lines are listed in.
var milestoneKinds = []milestoneKind{
	{"runs", []int{50, 100, 250, 500, 1000, 2000}},
	{"wickets", []int{5, 10, 25, 50, 100}},
	{"sixes", []int{10, 25, 50}},
}

const (
	maxUpcomingMilestones = 5
	maxReachedMilestones  = 6
)

// playerTotals is one player's career numbers now, and before the latest two matches.
type playerTotals struct {
	ID   int
	Name string
	Now  map[string]int
	Prev map[string]int
}

type upcomingMilestone struct {
	ID      int    `json:"id"`
	Name    string `json:"name"`
	Kind    string `json:"kind"`
	Current int    `json:"current"`
	Target  int    `json:"target"`
	Need    int    `json:"need"`
}

type reachedMilestone struct {
	ID     int    `json:"id"`
	Name   string `json:"name"`
	Kind   string `json:"kind"`
	Target int    `json:"target"`
}

// nextStep is the first step above current; ok is false once the last one is passed.
func nextStep(steps []int, current int) (int, bool) {
	for _, s := range steps {
		if s > current {
			return s, true
		}
	}
	return 0, false
}

// crossedStep is the highest step reached going from prev to now (prev < step <= now); 0 for none.
func crossedStep(steps []int, prev, now int) int {
	best := 0
	for _, s := range steps {
		if prev < s && s <= now {
			best = s
		}
	}
	return best
}

// buildMilestones picks, for each player, the milestone they are closest to (the fullest
// progress bar: current / target, among things they have started on), keeps the closest few
// across the squad, and lists the milestones crossed in the latest two matches.
func buildMilestones(players []playerTotals) ([]upcomingMilestone, []reachedMilestone) {
	upcoming := []upcomingMilestone{}
	reached := []reachedMilestone{}

	// a*d > c*b compares a/b with c/d without floating point
	closer := func(a, b upcomingMilestone) bool {
		l, r := a.Current*b.Target, b.Current*a.Target
		if l != r {
			return l > r
		}
		if a.Need != b.Need {
			return a.Need < b.Need
		}
		return a.Name < b.Name
	}

	for _, p := range players {
		var best *upcomingMilestone
		for _, k := range milestoneKinds {
			now, prev := p.Now[k.name], p.Prev[k.name]
			if step := crossedStep(k.steps, prev, now); step > 0 {
				reached = append(reached, reachedMilestone{ID: p.ID, Name: p.Name, Kind: k.name, Target: step})
			}
			if now <= 0 {
				continue
			}
			target, ok := nextStep(k.steps, now)
			if !ok {
				continue
			}
			m := upcomingMilestone{ID: p.ID, Name: p.Name, Kind: k.name, Current: now, Target: target, Need: target - now}
			if best == nil || closer(m, *best) {
				best = &m
			}
		}
		if best != nil {
			upcoming = append(upcoming, *best)
		}
	}

	sort.SliceStable(upcoming, func(i, j int) bool { return closer(upcoming[i], upcoming[j]) })
	if len(upcoming) > maxUpcomingMilestones {
		upcoming = upcoming[:maxUpcomingMilestones]
	}

	kindOrder := map[string]int{}
	for i, k := range milestoneKinds {
		kindOrder[k.name] = i
	}
	sort.SliceStable(reached, func(i, j int) bool {
		a, b := reached[i], reached[j]
		if a.Kind != b.Kind {
			return kindOrder[a.Kind] < kindOrder[b.Kind]
		}
		if a.Target != b.Target {
			return a.Target > b.Target
		}
		return a.Name < b.Name
	})
	if len(reached) > maxReachedMilestones {
		reached = reached[:maxReachedMilestones]
	}
	return upcoming, reached
}

// GET /api/stats/milestones — {"upcoming": [...], "reached": [...]}, both empty for a new club.
func (s *Server) GetMilestones(c *gin.Context) {
	rows, err := s.DB.Query(`SELECT * FROM fn_milestone_totals()`)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to fetch milestones"})
		return
	}
	defer rows.Close()

	players := []playerTotals{}
	for rows.Next() {
		var p playerTotals
		var runs, wickets, sixes, prevRuns, prevWickets, prevSixes int
		if err := rows.Scan(&p.ID, &p.Name, &runs, &wickets, &sixes, &prevRuns, &prevWickets, &prevSixes); err != nil {
			continue
		}
		p.Now = map[string]int{"runs": runs, "wickets": wickets, "sixes": sixes}
		p.Prev = map[string]int{"runs": prevRuns, "wickets": prevWickets, "sixes": prevSixes}
		players = append(players, p)
	}
	upcoming, reached := buildMilestones(players)
	c.JSON(http.StatusOK, gin.H{"upcoming": upcoming, "reached": reached})
}
