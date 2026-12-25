package pdfparser

import (
	"reflect"
	"testing"
)

// The scorer's PDF ends with a page of graphs (scorer/src/pdfcharts.js). This is that page as
// the reader sees it: a heading, short chart titles with the innings number, whole numbers from
// the axes, the page footers. None of it may become a batsman or a bowler, or change the match.
const graphsPage = "Challengers Scorer  -  page 1 of 2\nMatch graphs\nRed dots mark wickets. The innings are numbered in scorecard order.\n" +
	"Runs per over, innings 1\n0\n5\n10\n15\n20\n1\n2\nRuns per over, innings 2\n0\n5\n10\n15\n20\n1\n" +
	"Score by over\nInnings 1\nInnings 2\n0\n5\n10\n15\n20\n0\n1\n2\nChallengers Scorer  -  page 2 of 2\n"

func TestGraphsPageAddsNothing(t *testing.T) {
	plain := ParseText(scorerApp)
	withGraphs := ParseText(scorerApp + graphsPage)
	if len(plain.SuggestedBatting) == 0 || len(plain.SuggestedBowling) == 0 {
		t.Fatalf("the scorecard itself was not read: %+v", plain)
	}
	if !reflect.DeepEqual(plain.SuggestedBatting, withGraphs.SuggestedBatting) {
		t.Errorf("batting changed:\n%+v\n%+v", plain.SuggestedBatting, withGraphs.SuggestedBatting)
	}
	if !reflect.DeepEqual(plain.SuggestedBowling, withGraphs.SuggestedBowling) {
		t.Errorf("bowling changed:\n%+v\n%+v", plain.SuggestedBowling, withGraphs.SuggestedBowling)
	}
	if !reflect.DeepEqual(plain.Fixture, withGraphs.Fixture) || !reflect.DeepEqual(plain.Meta, withGraphs.Meta) {
		t.Errorf("match details changed:\n%+v %+v\n%+v %+v", plain.Fixture, plain.Meta, withGraphs.Fixture, withGraphs.Meta)
	}
}

// The other two ways of reading (glued text, spaced lines) must not find rows in the page either.
func TestGraphsPageAloneHasNoRows(t *testing.T) {
	if bat, bowl := parseLineFormat("BowlerOMRWER\n" + graphsPage); len(bat)+len(bowl) != 0 {
		t.Errorf("line format read rows from the graphs page: %+v %+v", bat, bowl)
	}
	if bat, bowl := parseGlued("BowlerOMRWER" + graphsPage); len(bat)+len(bowl) != 0 {
		t.Errorf("glued format read rows from the graphs page: %+v %+v", bat, bowl)
	}
	if bat, bowl := parseSpacedLines(graphsPage); len(bat)+len(bowl) != 0 {
		t.Errorf("spaced lines read rows from the graphs page: %+v %+v", bat, bowl)
	}
}
