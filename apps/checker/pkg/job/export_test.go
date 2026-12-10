package job

import (
	"testing"
	"time"
)

// SetHTTPJobRetryBudgetForTest overrides the HTTPJob retry budget for one test.
func SetHTTPJobRetryBudgetForTest(t *testing.T, d time.Duration) {
	t.Helper()

	prev := httpJobRetryBudget
	httpJobRetryBudget = d
	t.Cleanup(func() { httpJobRetryBudget = prev })
}
