package assertions

import (
	"encoding/json"
	"fmt"
	"slices"
	"strconv"
	"strings"

	"github.com/spyzhov/ajson"

	"github.com/openstatushq/openstatus/apps/checker/request"
)

type BodyString struct {
	AssertionType request.AssertionType    `json:"type"`
	Comparator    request.StringComparator `json:"compare"`
	Target        string                   `json:"target"`
}

type StatusTarget struct {
	AssertionType request.AssertionType    `json:"type"`
	Comparator    request.NumberComparator `json:"compare"`
	Target        int64                    `json:"target"`
}

type HeaderTarget struct {
	AssertionType request.AssertionType    `json:"type"`
	Comparator    request.StringComparator `json:"compare"`
	Target        string                   `json:"target"`
	Key           string                   `json:"key"`
}

type JsonBodyTarget struct {
	StringTargetType
	Path string `json:"path"`
}

type StringTargetType struct {
	Comparator request.StringComparator `json:"compare"`
	Target     string                   `json:"target"`
}

type RecordTarget struct {
	Comparator request.RecordComparator `json:"compare"`
	Target     string                   `json:"target"`
	Key        request.Record           `json:"key"`
}

func (target StringTargetType) StringEvaluate(s string) bool {
	switch target.Comparator {
	case request.StringContains:
		return strings.Contains(s, target.Target)
	case request.StringNotContains:
		return !strings.Contains(s, target.Target)
	case request.StringEmpty:
		return s == ""
	case request.StringNotEmpty:
		return s != ""
	case request.StringEquals:
		return s == target.Target
	case request.StringNotEquals:
		return s != target.Target
	case request.StringGreaterThan:
		return s > target.Target
	case request.StringGreaterThanEqual:
		return s >= target.Target
	case request.StringLowerThan:
		return s < target.Target
	case request.StringLowerThanEqual:
		return s <= target.Target
	}

	return false
}

func (target HeaderTarget) HeaderEvaluate(s string) bool {
	headers := make(map[string]any)

	if err := json.Unmarshal([]byte(s), &headers); err != nil {
		return false
	}

	for key, value := range headers {
		if strings.EqualFold(key, target.Key) {
			t := StringTargetType{Comparator: target.Comparator, Target: target.Target}
			return t.StringEvaluate(fmt.Sprintf("%v", value))
		}
	}

	return false
}

func (target StatusTarget) StatusEvaluate(value int64) bool {
	switch target.Comparator {
	case request.NumberEquals:
		return target.Target == value
	case request.NumberNotEquals:
		return target.Target != value
	case request.NumberGreaterThan:
		return value > target.Target
	case request.NumberGreaterThanEqual:
		return value >= target.Target
	case request.NumberLowerThan:
		return value < target.Target
	case request.NumberLowerThanEqual:
		return value <= target.Target
	default:
		return false
	}
}

func (target RecordTarget) RecordEvaluate(s []string) bool {
	switch target.Comparator {
	case request.RecordEquals:
		return slices.Contains(s, target.Target)
	case request.RecordNotEquals:
		return !slices.Contains(s, target.Target)
	case request.RecordContains:
		for _, record := range s {
			if strings.Contains(record, target.Target) {
				return true
			}
		}
		return false
	case request.RecordNotContains:
		for _, record := range s {
			if strings.Contains(record, target.Target) {
				return false
			}
		}
		return true
	default:
		return false
	}
}

// JsonBodyEvaluate compares the first JSONPath match in body as a string.
// A path with no match compares as an empty string, and a body that is not
// JSON fails.
func (target JsonBodyTarget) JsonBodyEvaluate(body string) bool {
	root, err := ajson.Unmarshal([]byte(body))
	if err != nil {
		return false
	}

	nodes, err := root.JSONPath(target.Path)
	if err != nil {
		return false
	}

	value := ""
	if len(nodes) > 0 {
		if value, err = jsString(nodes[0]); err != nil {
			return false
		}
	}

	return target.StringEvaluate(value)
}

// jsString renders a JSON value the way JavaScript's String() does.
func jsString(n *ajson.Node) (string, error) {
	switch {
	case n.IsNull():
		return "null", nil
	case n.IsString():
		return n.GetString()
	case n.IsBool():
		b, err := n.GetBool()
		return strconv.FormatBool(b), err
	case n.IsNumeric():
		f, err := n.GetNumeric()
		return jsNumber(f), err
	case n.IsObject():
		return "[object Object]", nil
	case n.IsArray():
		elems, err := n.GetArray()
		if err != nil {
			return "", err
		}
		parts := make([]string, len(elems))
		for i, e := range elems {
			if e.IsNull() {
				continue
			}
			if parts[i], err = jsString(e); err != nil {
				return "", err
			}
		}
		return strings.Join(parts, ","), nil
	}

	return "", fmt.Errorf("unsupported JSON node type %v", n.Type())
}

// jsNumber formats a float the way JavaScript's Number.prototype.toString does.
func jsNumber(f float64) string {
	if f == 0 {
		return "0"
	}

	s := strconv.FormatFloat(f, 'e', -1, 64)
	neg := strings.HasPrefix(s, "-")
	s = strings.TrimPrefix(s, "-")
	mantissa, exponent, _ := strings.Cut(s, "e")
	digits := strings.Replace(mantissa, ".", "", 1)
	exp, _ := strconv.Atoi(exponent)

	n := exp + 1
	k := len(digits)
	var out string
	switch {
	case k <= n && n <= 21:
		out = digits + strings.Repeat("0", n-k)
	case 0 < n && n <= 21:
		out = digits[:n] + "." + digits[n:]
	case -6 < n && n <= 0:
		out = "0." + strings.Repeat("0", -n) + digits
	default:
		out = digits[:1]
		if k > 1 {
			out += "." + digits[1:]
		}
		e, sign := n-1, "+"
		if e < 0 {
			e, sign = -e, "-"
		}
		out += "e" + sign + strconv.Itoa(e)
	}
	if neg {
		out = "-" + out
	}

	return out
}
