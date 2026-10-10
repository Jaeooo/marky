# Code highlighting

Light+ and Dark+ follow the app theme. Search for `greet(name: string)` across coloured tokens.

```ts
// Tabs, blank lines and Unicode stay in the copied source.
function greet(name: string): string {
	const message = `Hello, ${name} — 한글 😀`;

	return message;
}
```

<textarea aria-label="Copy verification" placeholder="Paste copied code here" rows="7"></textarea>

## Other languages

```python
def greet(name: str) -> str:
    # A comment
    return f"Hello, {name}"
```

```json
{
  "message": "한글 <tag> & 😀",
  "enabled": true,
  "count": 42
}
```

```tsx
export function Greeting({ name }: { name: string }) {
  return <button title="Greeting">Hello, {name}</button>;
}
```

## Plain text and inline code

Inline `const n = 1` stays inline. An unlabelled or unknown block stays plain.

```
function this_is_plain() { return "no guessing"; }
```

```custom-lang
literal <tag> & 😀
```

## Diagram

```mermaid
graph LR
  A[Code] --> B[Read]
  B --> C[Copy]
```
