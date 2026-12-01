#!/usr/bin/env node
/**
 * Build the GitHub Pages site: the five READMEs, one page per locale.
 *
 * The READMEs at the repository root are the single source of truth for the
 * project's prose. GitHub reads them directly, the plugin market and npm read
 * them through `tools/sync-plugin-readmes.mjs`, and this script renders the same
 * five files — so an edit to a README reaches the site on the next push and
 * nothing has to be kept in step by hand.
 *
 * Three rewrites happen on the way in, all of them mechanical:
 *
 *  - locale links (`README.zh.md` and its siblings) become the site's own URLs;
 *  - `docs/...` assets become absolute under the site base, because a page at
 *    `/zh/` would otherwise resolve them against `/zh/docs/`;
 *  - `LICENSE` becomes a link into the repository, since the file is not part of
 *    the site.
 *
 * The locale switcher's own line is dropped from the prose: the page's nav
 * carries it, and the copies' relative links point at files the site does not
 * publish.
 *
 * Usage:
 *   node site/build.mjs                  write _site/
 *   node site/build.mjs --out some/dir   write somewhere else
 *
 * `PAGES_BASE` overrides the sub-path the site is served from. It defaults to
 * `/<repo>/` because a project site lives under the repository name; set it to
 * `/` for a custom domain served from the root.
 *
 * @module build
 */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import MarkdownIt from 'markdown-it'

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))

/** The repository this site belongs to; the owner also names the Pages host. */
const REPO = 'Mng12345/dsh-desktop-pet-codex'
const OWNER = REPO.split('/')[0].toLowerCase()
const ORIGIN = `https://${OWNER}.github.io`

/** Make a base path absolute and trailing-slashed: `x` -> `/x/`, `/` -> `/`. */
const normalizeBase = (value) => {
  const trimmed = value.trim().replace(/^\/+|\/+$/gu, '')
  return trimmed === '' ? '/' : `/${trimmed}/`
}

const BASE = normalizeBase(process.env.PAGES_BASE ?? `/${REPO.split('/')[1]}/`)

/** The address the READMEs point at. */
const SELF_URL = `${ORIGIN}${BASE}`

/**
 * Matches a markdown link to that address, capturing its label.
 *
 * The READMEs advertise this site, and this site renders the READMEs, so
 * without this a page would carry a link to itself. The label stays as text.
 */
const SELF_LINK = new RegExp(
  `\\[([^\\]]+)\\]\\(${SELF_URL.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')}?\\)`,
  'gu',
)

/**
 * The five editions of the README, in the order the switcher shows them.
 *
 * `dir` is the page's directory under the site root (empty for the default),
 * and `html` is the `lang` the page is written in — `zh-Hant` rather than
 * `zh-TW` because the translation is Traditional Chinese, not a region.
 */
const LOCALES = [
  {
    code: 'en',
    html: 'en',
    file: 'README.md',
    dir: '',
    label: 'English',
    title: 'a desktop pet for DeepSeek Harness',
  },
  {
    code: 'zh',
    html: 'zh-CN',
    file: 'README.zh.md',
    dir: 'zh/',
    label: '中文',
    title: '给 DeepSeek Harness 的桌面宠物',
  },
  {
    code: 'ja',
    html: 'ja',
    file: 'README.ja.md',
    dir: 'ja/',
    label: '日本語',
    title: 'DeepSeek Harness のデスクトップペット',
  },
  {
    code: 'zh-tw',
    html: 'zh-Hant',
    file: 'README.zh-tw.md',
    dir: 'zh-tw/',
    label: '繁體中文',
    title: '給 DeepSeek Harness 的桌面寵物',
  },
  {
    code: 'de',
    html: 'de',
    file: 'README.de.md',
    dir: 'de/',
    label: 'Deutsch',
    title: 'ein Desktop-Pet für DeepSeek Harness',
  },
]

// --- markdown ---------------------------------------------------------------

/** GitHub's heading anchors, near enough: keep letters and numbers, dash spaces. */
const slug = (text, seen) => {
  const base = text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/\s+/gu, '-')
  const count = seen.get(base) ?? 0
  seen.set(base, count + 1)
  return count === 0 ? base : `${base}-${count}`
}

const md = new MarkdownIt({ html: true, linkify: false, typographer: false })

/**
 * Give every heading the id its in-page links already point at.
 *
 * README sections are cross-linked by hand (`#build`, `#构建`, …) and those
 * anchors only work if the heading carries the matching id, which markdown-it
 * does not add by itself.
 */
md.core.ruler.push('heading-anchors', (state) => {
  const seen = new Map()
  for (let index = 0; index < state.tokens.length; index += 1) {
    const token = state.tokens[index]
    if (token.type !== 'heading_open') continue
    const inline = state.tokens[index + 1]
    const text = (inline?.children ?? [])
      .map((child) => (child.type === 'text' || child.type === 'code_inline' ? child.content : ''))
      .join('')
    token.attrSet('id', slug(text === '' ? (inline?.content ?? '') : text, seen))
  }
})

// --- the READMEs, prepared --------------------------------------------------

/** Where a link to a sibling document should land on the site. */
const LINK_TARGETS = new Map([
  ['README.md', BASE],
  ['README.zh.md', `${BASE}zh/`],
  ['README.ja.md', `${BASE}ja/`],
  ['README.zh-tw.md', `${BASE}zh-tw/`],
  ['README.de.md', `${BASE}de/`],
  ['LICENSE', `https://github.com/${REPO}/blob/HEAD/LICENSE`],
])

/**
 * Point a README's links and images at the places the site serves them from.
 *
 * @param source - the README as committed.
 * @returns the same markdown, safe to render at any depth under the base.
 */
const rewrite = (source) => {
  let out = source.replace(/^(?:English\s*\||\[English\]\()[^\n]*\n?/mu, '')
  for (const [from, to] of LINK_TARGETS) {
    out = out.split(`](${from})`).join(`](${to})`).split(`](./${from})`).join(`](${to})`)
  }
  out = out.replace(/(\]\()(?:\.\/)?docs\//gu, `$1${BASE}docs/`)
  out = out.replace(/(\bsrc=")(?:\.\/)?docs\//gu, `$1${BASE}docs/`)
  out = out.replace(SELF_LINK, '$1')
  return out
}

/**
 * Let a wide table scroll by itself instead of widening the page.
 *
 * The animation gallery is centred artwork rather than data, so it is marked
 * apart: the stylesheet drops the frame around it.
 */
const wrapTables = (html) =>
  html.replace(/<table\b([^>]*)>([\s\S]*?)<\/table>/gu, (_whole, attrs, inner) => {
    const gallery = /\balign="center"/u.test(attrs) ? ' table-gallery' : ''
    return `<div class="table-wrap${gallery}"><table${attrs}>${inner}</table></div>`
  })

/**
 * The opening prose of a README, flattened — the page's `description`.
 *
 * The first paragraph *of prose* is what is wanted, not the first paragraph:
 * every README opens with a short line that only links the documentation, and
 * taking that as the page's summary would describe the site as "Docs: GitBook".
 */
const describe = (source) => {
  let fallback = ''
  for (const block of source.split(/\r?\n\s*\r?\n/u)) {
    const text = block.trim()
    if (text === '' || /^(?:#|\||<|```)/u.test(text)) continue
    const plain = text
      .replace(/!\[([^\]]*)\]\([^)]*\)/gu, '$1')
      .replace(/\[([^\]]*)\]\([^)]*\)/gu, '$1')
      .replace(/[*`_>]/gu, '')
      .replace(/\s+/gu, ' ')
      .trim()
    if (plain === '') continue
    if (fallback === '') fallback = plain
    // A link line is a signpost, not a summary; the intro paragraph is long.
    // The signpost grows whenever another documentation host is added, so the
    // floor sits well above the longest one.
    if (plain.length >= 60) return plain
  }
  return fallback === '' ? 'A desktop pet for DeepSeek Harness.' : fallback
}

const escapeHtml = (value) =>
  value.replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;').replace(/"/gu, '&quot;')

/** Trim a description to something a search result will show whole. */
const clamp = (value, limit) => (value.length <= limit ? value : `${value.slice(0, limit - 1).trimEnd()}…`)

// --- the page ---------------------------------------------------------------

const page = (locale, body, description) => {
  const url = `${ORIGIN}${BASE}${locale.dir}`
  const title = `dsh-desktop-pet-codex · ${locale.title}`

  const alternates = LOCALES.map(
    (other) => `<link rel="alternate" hreflang="${other.html}" href="${ORIGIN}${BASE}${other.dir}">`,
  ).join('\n')

  const switcher = LOCALES.map((other) => {
    const current = other.code === locale.code ? ' aria-current="page"' : ''
    return `<a href="${BASE}${other.dir}" hreflang="${other.html}"${current}>${other.label}</a>`
  }).join('\n        ')

  return `<!DOCTYPE html>
<html lang="${locale.html}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<meta name="description" content="${escapeHtml(clamp(description, 180))}">
<link rel="canonical" href="${url}">
${alternates}
<link rel="icon" href="${BASE}icon.svg" type="image/svg+xml">
<link rel="stylesheet" href="${BASE}style.css">
<meta property="og:type" content="website">
<meta property="og:site_name" content="dsh-desktop-pet-codex">
<meta property="og:title" content="${escapeHtml(title)}">
<meta property="og:description" content="${escapeHtml(clamp(description, 180))}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${ORIGIN}${BASE}docs/roster.png">
<meta name="twitter:card" content="summary_large_image">
</head>
<body>
<header class="topbar">
  <div class="topbar-inner">
    <a class="brand" href="${BASE}"><img src="${BASE}icon.svg" alt="" width="26" height="26"><span>dsh-desktop-pet-codex</span></a>
    <nav class="locales" aria-label="Language">
        ${switcher}
    </nav>
    <a class="gh" href="https://github.com/${REPO}">GitHub ↗</a>
  </div>
</header>
<div class="wrap">
  <article class="doc">
${body}
  </article>
  <footer class="foot">
    <span>MIT License</span>
    <a href="https://github.com/${REPO}/releases">Releases</a>
    <a href="https://github.com/${REPO}/issues">Issues</a>
    <a href="https://github.com/${REPO}">Source</a>
  </footer>
</div>
</body>
</html>
`
}

const notFound = (description) => `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>404 · dsh-desktop-pet-codex</title>
<link rel="icon" href="${BASE}icon.svg" type="image/svg+xml">
<link rel="stylesheet" href="${BASE}style.css">
</head>
<body>
<main class="not-found">
  <p class="not-found-code">404</p>
  <p>${escapeHtml(description)}</p>
  <p><a href="${BASE}">Back to the pet</a></p>
</main>
</body>
</html>
`

// --- writing ----------------------------------------------------------------

const args = process.argv.slice(2)
const outFlag = args.indexOf('--out')
const OUT =
  outFlag >= 0 && args[outFlag + 1] !== undefined
    ? path.resolve(ROOT, args[outFlag + 1])
    : path.join(ROOT, '_site')

const write = (relative, contents) => {
  const target = path.join(OUT, relative)
  fs.mkdirSync(path.dirname(target), { recursive: true })
  fs.writeFileSync(target, contents)
}

fs.rmSync(OUT, { recursive: true, force: true })
fs.mkdirSync(OUT, { recursive: true })

// The two things every page needs from outside the prose. Markdown in docs/
// stays out: it is notes for the repository, not pages of the site.
fs.cpSync(path.join(ROOT, 'docs'), path.join(OUT, 'docs'), {
  recursive: true,
  filter: (source) => !source.endsWith('.md'),
})
fs.copyFileSync(path.join(ROOT, 'plugin', 'icon.svg'), path.join(OUT, 'icon.svg'))
fs.copyFileSync(path.join(ROOT, 'site', 'style.css'), path.join(OUT, 'style.css'))

let defaultDescription = ''

for (const locale of LOCALES) {
  const file = path.join(ROOT, locale.file)
  if (!fs.existsSync(file)) throw new Error(`build: ${locale.file} is missing`)
  const source = fs.readFileSync(file, 'utf8')
  const description = describe(source)
  if (locale.code === 'en') defaultDescription = description
  const body = wrapTables(md.render(rewrite(source)))
  write(path.join(locale.dir, 'index.html'), page(locale, body, description))
}

write('404.html', notFound(defaultDescription))

const files = fs.readdirSync(OUT, { recursive: true }).filter((entry) => fs.statSync(path.join(OUT, entry)).isFile())
console.log(`site: ${files.length} files under ${path.relative(ROOT, OUT) || '.'}, served at ${BASE}`)
for (const locale of LOCALES) console.log(`  ${locale.code.padEnd(6)} ${ORIGIN}${BASE}${locale.dir}`)
