package handlers

import (
	"testing"
	"time"
)

// SetRetryBudgetForTest overrides the retry budget for one test.
func SetRetryBudgetForTest(t *testing.T, d time.Duration) {
	t.Helper()

	prev := retryBudget
	retryBudget = d
	t.Cleanup(func() { retryBudget = prev })
}
