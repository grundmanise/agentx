// Package evals runs one prompt through an agent with and without a skill:
// it starts the agents' own command line tools, lays out the folder each run
// works in, and words what the grading agent is asked.
package evals

import "math"

// Side is the score of one side, 0 to 1, as the mean over its runs.
type Side struct {
	Score float64
	Runs  int
}

// Above is how likely with is to be the better side. A run counts as one
// trial whatever the number of its checks, since the checks of one answer
// pass and fail together. Each side's true score is taken as Beta(1+passes,
// 1+failures), and the answer is the chance that the first is above the
// second: 0.5 is a coin toss. Pure.
func Above(with, without Side) float64 {
	const steps = 2000
	a, b := beta(with), beta(without)
	var above, below, all float64
	for i := range steps {
		x := (float64(i) + 0.5) / steps
		pb := b(x)
		above += a(x) * (below + pb/2)
		below += pb
		all += a(x)
	}
	return above / (all * below)
}

// Confidence is how likely the difference of the two scores is to have the
// sign it has. Pure.
func Confidence(with, without Side) float64 {
	p := Above(with, without)
	if with.Score < without.Score {
		return 1 - p
	}
	return p
}

// beta is the density of a side's true score, without its constant.
func beta(s Side) func(x float64) float64 {
	passes := s.Score * float64(s.Runs)
	failures := float64(s.Runs) - passes
	return func(x float64) float64 {
		return math.Exp(passes*math.Log(x) + failures*math.Log(1-x))
	}
}

// Mean is the mean of values, 0 of none.
func Mean(values []float64) float64 {
	if len(values) == 0 {
		return 0
	}
	sum := 0.0
	for _, v := range values {
		sum += v
	}
	return sum / float64(len(values))
}
