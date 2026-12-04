package redact

import (
	"regexp"
	"sort"
	"strings"
)

type rule struct {
	name string
	re   *regexp.Regexp
	repl string
}

var rules = []rule{
	{name: "PRIVATE_KEY", re: regexp.MustCompile(`(?s)-----BEGIN [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----.*?(?:-----END [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----|$)`), repl: "[REDACTED:PRIVATE_KEY]"},
	{name: "JWT", re: regexp.MustCompile(`\beyJ[A-Za-z0-9_-]*\.eyJ[A-Za-z0-9_-]*\.[A-Za-z0-9_-]+`), repl: "[REDACTED:JWT]"},
	{name: "API_KEY", re: regexp.MustCompile(`\bsk-[A-Za-z0-9_-]{8,}`), repl: "[REDACTED:API_KEY]"},
	{name: "GITHUB_TOKEN", re: regexp.MustCompile(`\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})`), repl: "[REDACTED:GITHUB_TOKEN]"},
	{name: "SLACK_TOKEN", re: regexp.MustCompile(`\bxox[baprs]-[A-Za-z0-9-]{10,}`), repl: "[REDACTED:SLACK_TOKEN]"},
	{name: "AWS_ACCESS_KEY", re: regexp.MustCompile(`\bAKIA[0-9A-Z]{16}\b`), repl: "[REDACTED:AWS_ACCESS_KEY]"},
	{name: "GOOGLE_API_KEY", re: regexp.MustCompile(`\bAIza[0-9A-Za-z_-]{30,}`), repl: "[REDACTED:GOOGLE_API_KEY]"},
	{name: "HUGGINGFACE_TOKEN", re: regexp.MustCompile(`\bhf_[A-Za-z0-9]{20,}`), repl: "[REDACTED:HUGGINGFACE_TOKEN]"},
	{name: "NPM_TOKEN", re: regexp.MustCompile(`\bnpm_[A-Za-z0-9]{20,}`), repl: "[REDACTED:NPM_TOKEN]"},
	{name: "GOOGLE_OAUTH", re: regexp.MustCompile(`\bya29\.[A-Za-z0-9_-]{20,}`), repl: "[REDACTED:GOOGLE_OAUTH]"},
	{name: "TELEGRAM_TOKEN", re: regexp.MustCompile(`(?i)/bot\d+:[A-Za-z0-9_-]+`), repl: "[REDACTED:TELEGRAM_TOKEN]"},
	{name: "URL_CREDENTIALS", re: regexp.MustCompile(`(?i)\b(https?://)[^\s/:@?#"'<>]+:[^\s/@?#"'<>]+@`), repl: "$1[REDACTED-URL-USERINFO]@"},
	{name: "URL_QUERY", re: regexp.MustCompile(`(?i)([?&](?:access_token|api_key|apikey|token|secret|password|passwd|pwd|key|auth|sig|signature|sign|credential)=)[^&\s#]+`), repl: "$1[REDACTED:URL_QUERY]"},
	{name: "PAIRING_URL", re: regexp.MustCompile(`(?i)(#pair=)[^\s&#"']+`), repl: "$1[REDACTED:PAIRING_URL]"},
	{name: "BEARER_TOKEN", re: regexp.MustCompile(`(?i)\b(Bearer)[ \t]+[A-Za-z0-9._~+/=-]+`), repl: "$1 [REDACTED:BEARER_TOKEN]"},
	{name: "BASIC_AUTH", re: regexp.MustCompile(`(?i)\b(Basic)[ \t]+[A-Za-z0-9._~+/=-]+`), repl: "$1 [REDACTED:BASIC_AUTH]"},
	{name: "EMAIL", re: regexp.MustCompile(`\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b`), repl: "[REDACTED:EMAIL]"},
}

var (
	camelBoundary   = regexp.MustCompile(`([a-z0-9])([A-Z])`)
	keySeparators   = strings.NewReplacer("-", "", "_", "", ".", "")
	tokenStatistics = map[string]bool{
		"maxtokens": true, "maxinputtokens": true, "maxoutputtokens": true, "inputtokens": true, "outputtokens": true, "totaltokens": true,
		"prompttokens": true, "completiontokens": true, "tokencount": true, "tokenusage": true, "tokenlimit": true, "budgettokens": true,
		"cachereadtokens": true, "cachecreationtokens": true, "cachewritetokens": true, "reasoningtokens": true, "contexttokens": true, "thinkingtokens": true,
	}
	sensitivePart = regexp.MustCompile(`(?:^|[_.-])(?:tokens?|keys?|secrets?|passwords?|passwds?|pwd|pass|auth|authorization|cookies?|credentials?|apikeys?|apisecrets?|privatekeys?|accesskeys?|webhooks?|bearer|dsn|sessionid|sig|signature|sign)(?:$|[_.-])`)
	sensitiveName = regexp.MustCompile(`(?:^|[_.-])(?:connection[_-]?strings?|session[_-]id|x[_-]ekd[_-]bridge)(?:$|[_.-])`)
	secretHeader  = regexp.MustCompile(`(?i)^(?:authorization|proxy-authorization|cookie|set-cookie|x-api-key|x-ekd-bridge)$`)
	lineHead      = regexp.MustCompile(`(?i)(?:^|[^?&#/\w$-])(?:(-H|--header|-e|--env)(?:[ \t]*=[ \t]*|[ \t]+)["']?([A-Za-z_$][\w$-]*)["']?[ \t]*[:=][ \t]*|(--[A-Za-z][\w-]*)["']?(?:[ \t]*=[ \t]*|[ \t]+)|([A-Za-z_$][\w$-]*)["']?[ \t]*[:=][ \t]*)`)
	lineMask      = regexp.MustCompile(`^\[REDACTED(?::[A-Z_]+)?\]$`)
)

func isSensitiveKey(key string) bool {
	name := strings.ToLower(camelBoundary.ReplaceAllString(key, "${1}_$2"))
	return !tokenStatistics[keySeparators.Replace(name)] && (sensitivePart.MatchString(name) || sensitiveName.MatchString(name))
}

func redactLines(s string, findings map[string]bool) string {
	var out strings.Builder
	cursor := 0
	for scan := 0; scan < len(s); {
		m := lineHead.FindStringSubmatchIndex(s[scan:])
		if m == nil {
			break
		}
		start := scan
		scan += m[1]
		name := "SECRET_ASSIGNMENT"
		switch {
		case m[2] >= 0:
			option := strings.ToLower(s[start+m[2] : start+m[3]])
			key := s[start+m[4] : start+m[5]]
			sensitive := secretHeader.MatchString(key)
			if option == "-e" || option == "--env" {
				sensitive = isSensitiveKey(key)
			}
			if !sensitive {
				scan = start + m[3]
				continue
			}
			name = "CLI_TOKEN"
		case m[6] >= 0:
			if !isSensitiveKey(s[start+m[6] : start+m[7]]) {
				continue
			}
			name = "CLI_TOKEN"
		default:
			if !isSensitiveKey(s[start+m[8] : start+m[9]]) {
				continue
			}
		}
		end := len(s)
		if offset := strings.IndexAny(s[scan:], "\r\n"); offset >= 0 {
			end = scan + offset
		}
		if end == scan || lineMask.MatchString(s[scan:end]) {
			continue
		}
		if findings != nil {
			findings[name] = true
		} else {
			out.WriteString(s[cursor:scan])
			out.WriteString("[REDACTED:" + name + "]")
			cursor = end
		}
		scan = end
	}
	if cursor == 0 {
		return s
	}
	out.WriteString(s[cursor:])
	return out.String()
}

func Text(s string) string {
	for _, r := range rules {
		s = r.re.ReplaceAllString(s, r.repl)
	}
	return redactLines(s, nil)
}

func Findings(s string) []string {
	seen := make(map[string]bool)
	for _, r := range rules {
		if !seen[r.name] && r.re.ReplaceAllString(s, r.repl) != s {
			seen[r.name] = true
		}
	}
	redactLines(s, seen)
	var out []string
	for name := range seen {
		out = append(out, name)
	}
	sort.Strings(out)
	return out
}

func JoinFindings(groups ...[]string) []string {
	seen := make(map[string]bool)
	var out []string
	for _, group := range groups {
		for _, item := range group {
			item = strings.TrimSpace(item)
			if item == "" || seen[item] {
				continue
			}
			seen[item] = true
			out = append(out, item)
		}
	}
	sort.Strings(out)
	return out
}
