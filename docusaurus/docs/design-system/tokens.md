---
title: Design tokens
---

# Design tokens

Two scales carry the design: **ink** for neutrals and **iris** for the accent.
Everything else, including the Infima variables Docusaurus itself reads, is
defined in terms of them. Override a token and the change reaches every rule
that reads it, in both colour modes.

The accent values are not typed here. They come from
`@vantagecompute/design-tokens`, the brand package the app and the website
read, whose stylesheet the theme loads ahead of its own. Its variables are
named `--vantage-color-*`, and the iris scale is defined in terms of them.

## Ink: the neutral scale

A slate-blue neutral rather than a pure grey. Light mode:

| Token | Value | Typical use |
|---|---|---|
| `--ink-900` | `#0b1020` | Headings, code block background |
| `--ink-700` | `#1f2547` | Body text |
| `--ink-500` | `#4a5375` | Secondary text, sidebar and TOC links |
| `--ink-400` | `#6b7494` | Decoration only: list markers, separators, chevrons. Never text (see below) |
| `--ink-300` | `#9aa1bd` | Disabled text, placeholders |
| `--ink-200` | `#c8cce0` | Strong borders |
| `--ink-100` | `#e6e8f2` | Borders, rules, TOC border |
| `--ink-50` | `#f4f5fb` | Inline code background, hover fills |
| `--paper` | `#fbfbfd` | Page background |

`--ink-400` is the one step that is not mirrored: it is `#6b7494` in both
modes, the ramp's fixed point. As text it measures 4.46:1 on the light page,
4.24:1 on a light `--ink-50` surface and 3.68 to 4.38:1 on every dark surface,
all under the 4.5:1 floor for text. Use `--ink-500` for muted text: it is
mirrored (`#4a5375` light, `#9aa1bd` dark) and clears 6.6:1 everywhere. Keep
`--ink-400` for things that are not read: list markers, breadcrumb separators,
chevrons, where the 3:1 non-text floor is what applies and it passes (4.6:1
light, 4.4:1 dark).

## Iris: the accent scale

| Token | Value | Brand token | Typical use |
|---|---|---|---|
| `--iris-900` | `#0d0c54` | `ink` | Deepest accent |
| `--iris-700` | `#4f35e8` | `purple-hover` | Links, active sidebar and TOC items |
| `--iris-600` | `#6145ff` | `purple` | Link hover |
| `--iris-500` | `#6145ff` | `purple` | Accent rules: blockquote border, diagram node border |
| `--iris-200` | `#dad2fd` | `lav-border` | Light accent borders |
| `--iris-100` | `#ebe7ff` | `lav-100` | Accent underlines |
| `--iris-50` | `#f8f6ff` | `lav-50` | Active menu background |

As text, `--iris-700` measures 6.42:1 at worst (on an `--ink-50` surface) and
6.76:1 on the page; `--iris-600` measures 5.07:1 at worst. Both clear the 4.5:1
floor on every light surface the theme draws.

Three aliases exist for readability at the call site, and are the names to
reach for in site-level CSS:

```css
--vantage-purple:      var(--iris-700);
--vantage-purple-dark: var(--iris-900);
--vantage-button:      var(--iris-500);
```

A filled control with white text reads neither alias. It reads
`--vantage-button-fill` (`purple`, white at 5.52:1) and
`--vantage-button-fill-hover` (`purple-hover`, 6.98:1), which keep those values
in both modes. `--vantage-button` follows `--iris-500` to lilac in dark mode,
where white text measures 2.33:1.

## Dark mode

Dark mode is not a separate palette. The same token names are redefined under
`[data-theme='dark']`, with the ink scale inverted so that `--ink-900` is the
lightest value rather than the darkest:

| Token | Light | Dark |
|---|---|---|
| `--ink-900` | `#0b1020` | `#f4f5fb` |
| `--ink-700` | `#1f2547` | `#d4d8e9` |
| `--ink-500` | `#4a5375` | `#9aa1bd` |
| `--ink-100` | `#e6e8f2` | `#1f2547` |
| `--ink-50` | `#f4f5fb` | `#161a36` |
| `--paper` | `#fbfbfd` | `#08050f` (`smoke-base`) |
| `--iris-700` | `#4f35e8` | `#ab9dff` (`lilac`) |
| `--iris-500` | `#6145ff` | `#ab9dff` (`lilac`) |
| `--iris-100` | `#ebe7ff` | `lilac` at 15% opacity |
| `--iris-50` | `#f8f6ff` | `lilac` at 10% opacity |

This inversion is why a rule written as `color: var(--ink-700)` needs no dark
variant, and why a rule written as `color: #1f2547` needs one and will not get
it. Write rules against tokens.

The dark accent is lilac, the brand's color for links and labels on dark
grounds. As text it measures 8.66:1 on the page and 5.50:1 at worst (on its
own 10% tint over a surface, a secondary button's hover). A link in the
article keeps its color on hover and its underline turns solid;
`--ifm-link-hover-color`, which Infima applies to other links, is white. The
brand purple is never text in dark mode, where it measures 3.66:1 on the page.
It stays a fill under white text: the button fills and the selected search
result.

The dark page is the brand's `smoke-base`, a violet black. The ink surfaces on
it (`--ink-50`, `--ink-100`) keep their slate blue.

Note the direction of the ink scale in dark mode when picking a token by feel:
`--ink-900` is the *foreground* end of the scale in both modes, not the dark
end.

## Infima variables

Docusaurus's own variables are mapped onto the scales, so restyling a
Docusaurus component usually means overriding a token rather than a selector:

```css
--ifm-color-primary:       var(--vantage-color-purple);  /* lilac in dark mode */
--ifm-heading-color:       var(--ink-900);
--ifm-font-color-base:     var(--ink-700);
--ifm-link-color:          var(--iris-700);
--ifm-link-hover-color:    var(--iris-600);
--ifm-code-background:     var(--ink-50);
--ifm-pre-background:      var(--ink-900);
--ifm-menu-color:          var(--ink-500);
--ifm-menu-color-active:   var(--iris-700);
--ifm-toc-border-color:    var(--ink-100);
```

The six shades of `--ifm-color-primary` (`-dark` to `-darkest`, `-light` to
`-lightest`) are brand tokens where one fits, and a `color-mix()` of the two
tokens beside them where none does. Infima reads `-dark` and `-darker` for
button hover and press, which the theme's own button rules replace.

The `--ifm-color-emphasis-*` ramp is mapped onto the ink scale as well, which
is what keeps third-party plugin components in the palette without either side
knowing about the other.
