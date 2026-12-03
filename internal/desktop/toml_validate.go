package desktop

import (
	"errors"
	"fmt"
	"math"
	"strconv"
	"strings"
	"unicode/utf8"
)

type tomlTableNode struct {
	fields          map[string]any
	definedExplicit bool
	definedDotted   bool
	frozen          bool
}

type tomlArrayTableNode struct {
	elements []*tomlTableNode
}

func newTOMLTableNode() *tomlTableNode {
	return &tomlTableNode{fields: map[string]any{}}
}

func (n *tomlTableNode) toPlainMap() map[string]any {
	out := make(map[string]any, len(n.fields))
	for k, v := range n.fields {
		out[k] = tomlNodeToPlain(v)
	}
	return out
}

func tomlNodeToPlain(v any) any {
	switch tv := v.(type) {
	case *tomlTableNode:
		return tv.toPlainMap()
	case *tomlArrayTableNode:
		res := make([]any, len(tv.elements))
		for i, el := range tv.elements {
			res[i] = el.toPlainMap()
		}
		return res
	case []any:
		res := make([]any, len(tv))
		for i, el := range tv {
			res[i] = tomlNodeToPlain(el)
		}
		return res
	default:
		return v
	}
}

type tomlParser struct {
	src string
	pos int
}

// parseTOMLDocument validates and parses a TOML 1.0 document into plain Go values.
func parseTOMLDocument(src string) (map[string]any, error) {
	if !utf8.ValidString(src) {
		return nil, errors.New("invalid UTF-8 in TOML document")
	}
	p := &tomlParser{src: src}
	root := newTOMLTableNode()
	current := root

	for {
		p.skipWS()
		if p.eof() {
			break
		}
		if p.peek() == '#' {
			if err := p.skipComment(); err != nil {
				return nil, err
			}
			if !p.eof() {
				if err := p.consumeNewline(); err != nil {
					return nil, err
				}
			}
			continue
		}
		if p.atNewline() {
			if err := p.consumeNewline(); err != nil {
				return nil, err
			}
			continue
		}
		if p.peek() == '[' {
			tbl, err := p.parseTableHeader(root)
			if err != nil {
				return nil, err
			}
			current = tbl
			if err := p.expectLineEnd(); err != nil {
				return nil, err
			}
			continue
		}
		if err := p.parseKeyValue(current); err != nil {
			return nil, err
		}
		if err := p.expectLineEnd(); err != nil {
			return nil, err
		}
	}

	return root.toPlainMap(), nil
}

func (p *tomlParser) eof() bool {
	return p.pos >= len(p.src)
}

func (p *tomlParser) peek() byte {
	return p.src[p.pos]
}

func (p *tomlParser) atNewline() bool {
	if p.eof() {
		return false
	}
	return p.src[p.pos] == '\n' || p.src[p.pos] == '\r'
}

func (p *tomlParser) consumeNewline() error {
	if p.eof() {
		return nil
	}
	if p.src[p.pos] == '\r' {
		if p.pos+1 < len(p.src) && p.src[p.pos+1] == '\n' {
			p.pos += 2
			return nil
		}
		return p.errf("bare carriage return is not allowed in TOML")
	}
	if p.src[p.pos] == '\n' {
		p.pos++
		return nil
	}
	return p.errf("expected newline")
}

func (p *tomlParser) skipWS() {
	for p.pos < len(p.src) && (p.src[p.pos] == ' ' || p.src[p.pos] == '\t') {
		p.pos++
	}
}

func (p *tomlParser) skipWSAndNewlines() error {
	for !p.eof() {
		switch p.src[p.pos] {
		case ' ', '\t':
			p.pos++
		case '\n', '\r':
			if err := p.consumeNewline(); err != nil {
				return err
			}
		case '#':
			if err := p.skipComment(); err != nil {
				return err
			}
		default:
			return nil
		}
	}
	return nil
}

func (p *tomlParser) skipComment() error {
	if p.eof() || p.src[p.pos] != '#' {
		return nil
	}
	p.pos++
	for !p.eof() {
		b := p.src[p.pos]
		if b == '\n' || b == '\r' {
			return nil
		}
		if (b <= 0x08) || (b >= 0x0a && b <= 0x1f) || b == 0x7f {
			return p.errf("control character 0x%02x not allowed in comment", b)
		}
		p.pos++
	}
	return nil
}

func (p *tomlParser) expectLineEnd() error {
	p.skipWS()
	if p.eof() {
		return nil
	}
	if p.peek() == '#' {
		if err := p.skipComment(); err != nil {
			return err
		}
		if p.eof() {
			return nil
		}
	}
	if p.atNewline() {
		return p.consumeNewline()
	}
	return p.errf("unexpected trailing character %q", p.peek())
}

func (p *tomlParser) errf(format string, args ...any) error {
	line := 1
	col := 1
	for i := 0; i < p.pos && i < len(p.src); i++ {
		if p.src[i] == '\n' {
			line++
			col = 1
		} else {
			col++
		}
	}
	return fmt.Errorf("TOML line %d col %d: %s", line, col, fmt.Sprintf(format, args...))
}

func (p *tomlParser) parseTableHeader(root *tomlTableNode) (*tomlTableNode, error) {
	isArray := false
	if strings.HasPrefix(p.src[p.pos:], "[[") {
		isArray = true
		p.pos += 2
	} else {
		p.pos++
	}
	keys, err := p.parseDottedKey()
	if err != nil {
		return nil, err
	}
	p.skipWS()
	if isArray {
		if !strings.HasPrefix(p.src[p.pos:], "]]") {
			return nil, p.errf("expected ']]' to close array-of-tables header")
		}
		p.pos += 2
	} else {
		if p.eof() || p.peek() != ']' {
			return nil, p.errf("expected ']' to close table header")
		}
		p.pos++
	}

	node := root
	for i := 0; i < len(keys)-1; i++ {
		seg := keys[i]
		existing, ok := node.fields[seg]
		if !ok {
			child := newTOMLTableNode()
			node.fields[seg] = child
			node = child
			continue
		}
		switch tv := existing.(type) {
		case *tomlTableNode:
			if tv.frozen {
				return nil, p.errf("cannot extend inline table %q", seg)
			}
			node = tv
		case *tomlArrayTableNode:
			if len(tv.elements) == 0 {
				return nil, p.errf("empty array-of-tables %q", seg)
			}
			node = tv.elements[len(tv.elements)-1]
		default:
			return nil, p.errf("cannot define table under non-table key %q", seg)
		}
	}

	last := keys[len(keys)-1]
	if isArray {
		existing, ok := node.fields[last]
		if !ok {
			arr := &tomlArrayTableNode{}
			elem := newTOMLTableNode()
			elem.definedExplicit = true
			arr.elements = append(arr.elements, elem)
			node.fields[last] = arr
			return elem, nil
		}
		arr, ok := existing.(*tomlArrayTableNode)
		if !ok {
			return nil, p.errf("key %q is already defined and is not an array-of-tables", last)
		}
		elem := newTOMLTableNode()
		elem.definedExplicit = true
		arr.elements = append(arr.elements, elem)
		return elem, nil
	}

	existing, ok := node.fields[last]
	if !ok {
		child := newTOMLTableNode()
		child.definedExplicit = true
		node.fields[last] = child
		return child, nil
	}
	child, ok := existing.(*tomlTableNode)
	if !ok {
		return nil, p.errf("cannot redefine non-table key %q as table", last)
	}
	if child.definedExplicit || child.definedDotted || child.frozen {
		return nil, p.errf("cannot redefine table %q", strings.Join(keys, "."))
	}
	child.definedExplicit = true
	return child, nil
}

func (p *tomlParser) parseKeyValue(target *tomlTableNode) error {
	keys, err := p.parseDottedKey()
	if err != nil {
		return err
	}
	p.skipWS()
	if p.eof() || p.peek() != '=' {
		return p.errf("expected '=' after key")
	}
	p.pos++
	p.skipWS()
	val, err := p.parseValue()
	if err != nil {
		return err
	}
	return assignTOMLDottedKey(target, keys, val, p)
}

func assignTOMLDottedKey(target *tomlTableNode, keys []string, val any, p *tomlParser) error {
	node := target
	for i := 0; i < len(keys)-1; i++ {
		seg := keys[i]
		existing, ok := node.fields[seg]
		if !ok {
			child := newTOMLTableNode()
			child.definedDotted = true
			node.fields[seg] = child
			node = child
			continue
		}
		child, ok := existing.(*tomlTableNode)
		if !ok {
			return p.errf("cannot traverse non-table key %q in dotted assignment", seg)
		}
		if child.frozen {
			return p.errf("cannot modify inline table %q via dotted key", seg)
		}
		if child.definedExplicit {
			return p.errf("cannot reopen explicit table %q via dotted key", seg)
		}
		child.definedDotted = true
		node = child
	}
	last := keys[len(keys)-1]
	if _, exists := node.fields[last]; exists {
		return p.errf("duplicate key %q", strings.Join(keys, "."))
	}
	node.fields[last] = val
	return nil
}

func (p *tomlParser) parseDottedKey() ([]string, error) {
	var keys []string
	for {
		p.skipWS()
		seg, err := p.parseSimpleKey()
		if err != nil {
			return nil, err
		}
		keys = append(keys, seg)
		p.skipWS()
		if !p.eof() && p.peek() == '.' {
			p.pos++
			continue
		}
		break
	}
	return keys, nil
}

func (p *tomlParser) parseSimpleKey() (string, error) {
	if p.eof() {
		return "", p.errf("unexpected end of input while parsing key")
	}
	switch p.peek() {
	case '"':
		if strings.HasPrefix(p.src[p.pos:], `"""`) {
			return "", p.errf("multiline string is not allowed as a key")
		}
		return p.parseBasicString()
	case '\'':
		if strings.HasPrefix(p.src[p.pos:], `'''`) {
			return "", p.errf("multiline literal string is not allowed as a key")
		}
		return p.parseLiteralString()
	default:
		start := p.pos
		for !p.eof() && isTOMLBareKeyChar(p.src[p.pos]) {
			p.pos++
		}
		if p.pos == start {
			return "", p.errf("invalid key starting with %q", p.peek())
		}
		return p.src[start:p.pos], nil
	}
}

func (p *tomlParser) parseValue() (any, error) {
	if p.eof() {
		return nil, p.errf("expected value, got end of input")
	}
	switch p.peek() {
	case '"':
		if strings.HasPrefix(p.src[p.pos:], `"""`) {
			return p.parseMultilineBasicString()
		}
		return p.parseBasicString()
	case '\'':
		if strings.HasPrefix(p.src[p.pos:], `'''`) {
			return p.parseMultilineLiteralString()
		}
		return p.parseLiteralString()
	case '[':
		return p.parseArray()
	case '{':
		return p.parseInlineTable()
	default:
		return p.parseScalar()
	}
}

func (p *tomlParser) parseBasicString() (string, error) {
	p.pos++ // skip opening '"'
	var buf strings.Builder
	for !p.eof() {
		b := p.src[p.pos]
		if b == '"' {
			p.pos++
			return buf.String(), nil
		}
		if b == '\n' || b == '\r' {
			return "", p.errf("unterminated basic string")
		}
		if b == '\\' {
			r, err := p.parseEscapeSeq()
			if err != nil {
				return "", err
			}
			buf.WriteRune(r)
			continue
		}
		if (b <= 0x08) || (b >= 0x0a && b <= 0x1f) || b == 0x7f {
			return "", p.errf("control character 0x%02x not allowed in basic string", b)
		}
		buf.WriteByte(b)
		p.pos++
	}
	return "", p.errf("unterminated basic string")
}

func (p *tomlParser) parseEscapeSeq() (rune, error) {
	p.pos++ // skip '\'
	if p.eof() {
		return 0, p.errf("incomplete escape sequence")
	}
	ch := p.src[p.pos]
	p.pos++
	switch ch {
	case 'b':
		return '\b', nil
	case 't':
		return '\t', nil
	case 'n':
		return '\n', nil
	case 'f':
		return '\f', nil
	case 'r':
		return '\r', nil
	case '"':
		return '"', nil
	case '\\':
		return '\\', nil
	case 'u':
		return p.parseUnicodeEscape(4)
	case 'U':
		return p.parseUnicodeEscape(8)
	default:
		return 0, p.errf("invalid escape sequence \\%c", ch)
	}
}

func (p *tomlParser) parseUnicodeEscape(digits int) (rune, error) {
	if p.pos+digits > len(p.src) {
		return 0, p.errf("incomplete unicode escape sequence")
	}
	hexStr := p.src[p.pos : p.pos+digits]
	for i := 0; i < digits; i++ {
		c := hexStr[i]
		if !((c >= '0' && c <= '9') || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F')) {
			return 0, p.errf("invalid hex digit in unicode escape %q", hexStr)
		}
	}
	cp, err := strconv.ParseUint(hexStr, 16, 32)
	if err != nil || !utf8.ValidRune(rune(cp)) {
		return 0, p.errf("invalid unicode scalar value %q", hexStr)
	}
	p.pos += digits
	return rune(cp), nil
}

func (p *tomlParser) parseMultilineBasicString() (string, error) {
	p.pos += 3 // skip opening """
	if !p.eof() && p.atNewline() {
		if err := p.consumeNewline(); err != nil {
			return "", err
		}
	}
	var buf strings.Builder
	for !p.eof() {
		b := p.src[p.pos]
		if b == '"' {
			count := 0
			for p.pos+count < len(p.src) && p.src[p.pos+count] == '"' {
				count++
			}
			if count < 3 {
				for i := 0; i < count; i++ {
					buf.WriteByte('"')
				}
				p.pos += count
				continue
			}
			if count <= 5 {
				for i := 0; i < count-3; i++ {
					buf.WriteByte('"')
				}
				p.pos += count
				return buf.String(), nil
			}
			return "", p.errf("too many consecutive quotes (%d) in multiline basic string", count)
		}
		if b == '\\' {
			// Check for line-ending backslash: \ followed by optional ws and newline.
			save := p.pos
			p.pos++
			for !p.eof() && (p.src[p.pos] == ' ' || p.src[p.pos] == '\t') {
				p.pos++
			}
			if !p.eof() && p.atNewline() {
				for !p.eof() {
					if p.src[p.pos] == ' ' || p.src[p.pos] == '\t' {
						p.pos++
						continue
					}
					if p.atNewline() {
						if err := p.consumeNewline(); err != nil {
							return "", err
						}
						continue
					}
					break
				}
				continue
			}
			p.pos = save
			r, err := p.parseEscapeSeq()
			if err != nil {
				return "", err
			}
			buf.WriteRune(r)
			continue
		}
		if b == '\r' {
			if err := p.consumeNewline(); err != nil {
				return "", err
			}
			buf.WriteByte('\n')
			continue
		}
		if b == '\n' {
			p.pos++
			buf.WriteByte('\n')
			continue
		}
		if (b <= 0x08) || (b >= 0x0b && b <= 0x1f) || b == 0x7f {
			return "", p.errf("control character 0x%02x not allowed in multiline basic string", b)
		}
		buf.WriteByte(b)
		p.pos++
	}
	return "", p.errf("unterminated multiline basic string")
}

func (p *tomlParser) parseLiteralString() (string, error) {
	p.pos++ // skip opening '\''
	start := p.pos
	for !p.eof() {
		b := p.src[p.pos]
		if b == '\'' {
			val := p.src[start:p.pos]
			p.pos++
			return val, nil
		}
		if b == '\n' || b == '\r' {
			return "", p.errf("unterminated literal string")
		}
		if (b <= 0x08) || (b >= 0x0a && b <= 0x1f) || b == 0x7f {
			return "", p.errf("control character 0x%02x not allowed in literal string", b)
		}
		p.pos++
	}
	return "", p.errf("unterminated literal string")
}

func (p *tomlParser) parseMultilineLiteralString() (string, error) {
	p.pos += 3 // skip opening '''
	if !p.eof() && p.atNewline() {
		if err := p.consumeNewline(); err != nil {
			return "", err
		}
	}
	var buf strings.Builder
	for !p.eof() {
		b := p.src[p.pos]
		if b == '\'' {
			count := 0
			for p.pos+count < len(p.src) && p.src[p.pos+count] == '\'' {
				count++
			}
			if count < 3 {
				for i := 0; i < count; i++ {
					buf.WriteByte('\'')
				}
				p.pos += count
				continue
			}
			if count <= 5 {
				for i := 0; i < count-3; i++ {
					buf.WriteByte('\'')
				}
				p.pos += count
				return buf.String(), nil
			}
			return "", p.errf("too many consecutive single quotes (%d) in multiline literal string", count)
		}
		if b == '\r' {
			if err := p.consumeNewline(); err != nil {
				return "", err
			}
			buf.WriteByte('\n')
			continue
		}
		if b == '\n' {
			p.pos++
			buf.WriteByte('\n')
			continue
		}
		if (b <= 0x08) || (b >= 0x0b && b <= 0x1f) || b == 0x7f {
			return "", p.errf("control character 0x%02x not allowed in multiline literal string", b)
		}
		buf.WriteByte(b)
		p.pos++
	}
	return "", p.errf("unterminated multiline literal string")
}

func (p *tomlParser) parseArray() ([]any, error) {
	p.pos++ // skip '['
	res := []any{}
	for {
		if err := p.skipWSAndNewlines(); err != nil {
			return nil, err
		}
		if p.eof() {
			return nil, p.errf("unterminated array")
		}
		if p.peek() == ']' {
			p.pos++
			return res, nil
		}
		val, err := p.parseValue()
		if err != nil {
			return nil, err
		}
		res = append(res, val)
		if err := p.skipWSAndNewlines(); err != nil {
			return nil, err
		}
		if p.eof() {
			return nil, p.errf("unterminated array")
		}
		if p.peek() == ',' {
			p.pos++
			continue
		}
		if p.peek() == ']' {
			p.pos++
			return res, nil
		}
		return nil, p.errf("expected ',' or ']' in array, got %q", p.peek())
	}
}

func (p *tomlParser) parseInlineTable() (*tomlTableNode, error) {
	p.pos++ // skip '{'
	tbl := newTOMLTableNode()
	p.skipWS()
	if p.eof() {
		return nil, p.errf("unterminated inline table")
	}
	if p.peek() == '}' {
		p.pos++
		tbl.frozen = true
		return tbl, nil
	}
	for {
		p.skipWS()
		if err := p.parseKeyValue(tbl); err != nil {
			return nil, err
		}
		p.skipWS()
		if p.eof() {
			return nil, p.errf("unterminated inline table")
		}
		if p.peek() == ',' {
			p.pos++
			p.skipWS()
			if !p.eof() && p.peek() == '}' {
				return nil, p.errf("trailing comma is not allowed in TOML 1.0 inline table")
			}
			continue
		}
		if p.peek() == '}' {
			p.pos++
			tbl.frozen = true
			return tbl, nil
		}
		return nil, p.errf("expected ',' or '}' in inline table, got %q", p.peek())
	}
}

func (p *tomlParser) parseScalar() (any, error) {
	start := p.pos
	for !p.eof() {
		b := p.src[p.pos]
		if b == ',' || b == ']' || b == '}' || b == '#' || b == '\n' || b == '\r' || b == '\t' {
			break
		}
		if b == ' ' {
			// Allow a single space separating YYYY-MM-DD and HH:MM:SS in RFC3339 datetime.
			if p.pos-start == 10 && isDatePrefix(p.src[start:p.pos]) && p.pos+1 < len(p.src) && isTOMLDigit(p.src[p.pos+1]) {
				p.pos++
				continue
			}
			break
		}
		p.pos++
	}
	raw := p.src[start:p.pos]
	if raw == "" {
		return nil, p.errf("empty scalar value")
	}
	if raw == "true" {
		return true, nil
	}
	if raw == "false" {
		return false, nil
	}
	if dt, ok := parseTOMLDateTime(raw); ok {
		return dt, nil
	}
	if iv, ok, err := parseTOMLInt(raw); err != nil {
		return nil, p.errf("%v", err)
	} else if ok {
		return iv, nil
	}
	if fv, ok, err := parseTOMLFloat(raw); err != nil {
		return nil, p.errf("%v", err)
	} else if ok {
		return fv, nil
	}
	return nil, p.errf("invalid TOML value %q", raw)
}

func isTOMLDigit(b byte) bool {
	return b >= '0' && b <= '9'
}

func isDatePrefix(s string) bool {
	return len(s) >= 10 &&
		isTOMLDigit(s[0]) && isTOMLDigit(s[1]) && isTOMLDigit(s[2]) && isTOMLDigit(s[3]) &&
		s[4] == '-' && isTOMLDigit(s[5]) && isTOMLDigit(s[6]) &&
		s[7] == '-' && isTOMLDigit(s[8]) && isTOMLDigit(s[9])
}

func parseTOMLDateTime(raw string) (string, bool) {
	// Local time: HH:MM:SS(.frac)?
	if len(raw) >= 8 && raw[2] == ':' && raw[5] == ':' {
		if validTOMLTime(raw) {
			return raw, true
		}
		return "", false
	}
	if !isDatePrefix(raw) {
		return "", false
	}
	year, _ := strconv.Atoi(raw[0:4])
	month, _ := strconv.Atoi(raw[5:7])
	day, _ := strconv.Atoi(raw[8:10])
	if !validCalendarDate(year, month, day) {
		return "", false
	}
	if len(raw) == 10 {
		return raw, true
	}
	sep := raw[10]
	if sep != 'T' && sep != 't' && sep != ' ' {
		return "", false
	}
	rest := raw[11:]
	if len(rest) < 8 {
		return "", false
	}
	timePart := rest
	offsetPart := ""
	if idx := strings.IndexAny(rest[8:], "Zz+-"); idx >= 0 {
		timePart = rest[:8+idx]
		offsetPart = rest[8+idx:]
	}
	if !validTOMLTime(timePart) {
		return "", false
	}
	if offsetPart == "" {
		return raw, true
	}
	if offsetPart == "Z" || offsetPart == "z" {
		return raw, true
	}
	if len(offsetPart) == 6 && (offsetPart[0] == '+' || offsetPart[0] == '-') &&
		isTOMLDigit(offsetPart[1]) && isTOMLDigit(offsetPart[2]) && offsetPart[3] == ':' &&
		isTOMLDigit(offsetPart[4]) && isTOMLDigit(offsetPart[5]) {
		oh, _ := strconv.Atoi(offsetPart[1:3])
		om, _ := strconv.Atoi(offsetPart[4:6])
		if oh <= 23 && om <= 59 {
			return raw, true
		}
	}
	return "", false
}

func validCalendarDate(year, month, day int) bool {
	if month < 1 || month > 12 || day < 1 {
		return false
	}
	daysInMonth := [13]int{0, 31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31}
	if month == 2 && ((year%4 == 0 && year%100 != 0) || year%400 == 0) {
		return day <= 29
	}
	return day <= daysInMonth[month]
}

func validTOMLTime(s string) bool {
	if len(s) < 8 || !isTOMLDigit(s[0]) || !isTOMLDigit(s[1]) || s[2] != ':' ||
		!isTOMLDigit(s[3]) || !isTOMLDigit(s[4]) || s[5] != ':' ||
		!isTOMLDigit(s[6]) || !isTOMLDigit(s[7]) {
		return false
	}
	hh, _ := strconv.Atoi(s[0:2])
	mm, _ := strconv.Atoi(s[3:5])
	ss, _ := strconv.Atoi(s[6:8])
	if hh > 23 || mm > 59 || ss > 60 {
		return false
	}
	if len(s) == 8 {
		return true
	}
	if s[8] != '.' || len(s) == 9 {
		return false
	}
	for i := 9; i < len(s); i++ {
		if !isTOMLDigit(s[i]) {
			return false
		}
	}
	return true
}

func stripUnderscoresDigits(s string, pred func(byte) bool) (string, bool) {
	if len(s) == 0 || s[0] == '_' || s[len(s)-1] == '_' {
		return "", false
	}
	var buf strings.Builder
	prevUnderscore := false
	for i := 0; i < len(s); i++ {
		b := s[i]
		if b == '_' {
			if prevUnderscore {
				return "", false
			}
			prevUnderscore = true
			continue
		}
		if !pred(b) {
			return "", false
		}
		prevUnderscore = false
		buf.WriteByte(b)
	}
	return buf.String(), buf.Len() > 0
}

func isHexByte(b byte) bool {
	return isTOMLDigit(b) || (b >= 'a' && b <= 'f') || (b >= 'A' && b <= 'F')
}

func isOctByte(b byte) bool { return b >= '0' && b <= '7' }
func isBinByte(b byte) bool { return b == '0' || b == '1' }

func parseTOMLInt(raw string) (int64, bool, error) {
	if strings.HasPrefix(raw, "0x") {
		digits, ok := stripUnderscoresDigits(raw[2:], isHexByte)
		if !ok {
			return 0, false, fmt.Errorf("invalid hex integer %q", raw)
		}
		v, err := strconv.ParseInt(digits, 16, 64)
		if err != nil {
			return 0, false, fmt.Errorf("hex integer out of range %q: %w", raw, err)
		}
		return v, true, nil
	}
	if strings.HasPrefix(raw, "0o") {
		digits, ok := stripUnderscoresDigits(raw[2:], isOctByte)
		if !ok {
			return 0, false, fmt.Errorf("invalid octal integer %q", raw)
		}
		v, err := strconv.ParseInt(digits, 8, 64)
		if err != nil {
			return 0, false, fmt.Errorf("octal integer out of range %q: %w", raw, err)
		}
		return v, true, nil
	}
	if strings.HasPrefix(raw, "0b") {
		digits, ok := stripUnderscoresDigits(raw[2:], isBinByte)
		if !ok {
			return 0, false, fmt.Errorf("invalid binary integer %q", raw)
		}
		v, err := strconv.ParseInt(digits, 2, 64)
		if err != nil {
			return 0, false, fmt.Errorf("binary integer out of range %q: %w", raw, err)
		}
		return v, true, nil
	}
	if strings.ContainsAny(raw, ".eE") {
		return 0, false, nil
	}
	body := raw
	sign := ""
	if body[0] == '+' || body[0] == '-' {
		sign = body[:1]
		body = body[1:]
	}
	if body == "" {
		return 0, false, nil
	}
	if body == "inf" || body == "nan" {
		return 0, false, nil
	}
	if len(body) > 1 && body[0] == '0' {
		return 0, false, fmt.Errorf("leading zero not allowed in integer %q", raw)
	}
	digits, ok := stripUnderscoresDigits(body, isTOMLDigit)
	if !ok {
		return 0, false, nil
	}
	v, err := strconv.ParseInt(sign+digits, 10, 64)
	if err != nil {
		return 0, false, fmt.Errorf("integer out of range %q: %w", raw, err)
	}
	return v, true, nil
}

func parseTOMLFloat(raw string) (float64, bool, error) {
	body := raw
	sign := 1.0
	if body[0] == '+' || body[0] == '-' {
		if body[0] == '-' {
			sign = -1.0
		}
		body = body[1:]
	}
	switch body {
	case "inf":
		return sign * math.Inf(1), true, nil
	case "nan":
		return math.NaN(), true, nil
	}
	if !strings.ContainsAny(body, ".eE") {
		return 0, false, nil
	}
	expIdx := strings.IndexAny(body, "eE")
	mantissa := body
	expPart := ""
	if expIdx >= 0 {
		mantissa = body[:expIdx]
		expPart = body[expIdx+1:]
		if expPart == "" {
			return 0, false, fmt.Errorf("missing exponent in float %q", raw)
		}
	}
	var cleaned strings.Builder
	if sign < 0 {
		cleaned.WriteByte('-')
	}
	dotIdx := strings.IndexByte(mantissa, '.')
	if dotIdx >= 0 {
		intStr := mantissa[:dotIdx]
		fracStr := mantissa[dotIdx+1:]
		if intStr == "" || fracStr == "" || strings.ContainsRune(fracStr, '.') {
			return 0, false, fmt.Errorf("invalid decimal point in float %q", raw)
		}
		if len(intStr) > 1 && intStr[0] == '0' {
			return 0, false, fmt.Errorf("leading zero not allowed in float %q", raw)
		}
		ci, okI := stripUnderscoresDigits(intStr, isTOMLDigit)
		cf, okF := stripUnderscoresDigits(fracStr, isTOMLDigit)
		if !okI || !okF {
			return 0, false, fmt.Errorf("invalid digits in float %q", raw)
		}
		cleaned.WriteString(ci)
		cleaned.WriteByte('.')
		cleaned.WriteString(cf)
	} else {
		if len(mantissa) > 1 && mantissa[0] == '0' {
			return 0, false, fmt.Errorf("leading zero not allowed in float %q", raw)
		}
		ci, okI := stripUnderscoresDigits(mantissa, isTOMLDigit)
		if !okI {
			return 0, false, fmt.Errorf("invalid mantissa in float %q", raw)
		}
		cleaned.WriteString(ci)
	}
	if expIdx >= 0 {
		expSign := ""
		if expPart[0] == '+' || expPart[0] == '-' {
			expSign = expPart[:1]
			expPart = expPart[1:]
		}
		ce, okE := stripUnderscoresDigits(expPart, isTOMLDigit)
		if !okE {
			return 0, false, fmt.Errorf("invalid exponent in float %q", raw)
		}
		cleaned.WriteByte('e')
		cleaned.WriteString(expSign)
		cleaned.WriteString(ce)
	}
	v, err := strconv.ParseFloat(cleaned.String(), 64)
	if err != nil && !errors.Is(err, strconv.ErrRange) {
		return 0, false, fmt.Errorf("invalid float %q: %w", raw, err)
	}
	return v, true, nil
}
