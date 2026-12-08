import React, {useCallback, useEffect, useId, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import clsx from 'clsx';
import {useHistory} from '@docusaurus/router';
import useDocusaurusContext from '@docusaurus/useDocusaurusContext';

import styles from './styles.module.css';

/**
 * Search for one developer spoke.
 *
 * The theme builds a Pagefind index from the spoke's own output after every
 * production build (src/search.cts) and writes it to <baseUrl>pagefind/. This
 * component loads that bundle on first use and searches it, so results never
 * leave the spoke the reader is on.
 *
 * A theme component of its own, not @theme/SearchBar, so it can never shadow
 * the Algolia search box a public site gets from theme-search-algolia.
 *
 * The button reuses the DocSearch-Button classes on purpose: the theme already
 * styles them for the navbar, including the icon-only treatment below 1200px,
 * so the spoke's search control looks like the public site's.
 */

const MAX_PAGES = 8;
const MAX_SECTIONS_PER_PAGE = 3;

// One load per page view, shared by every instance. A failed load is
// forgotten so the next open can try again.
let pagefindPromise = null;

function loadPagefind(baseUrl) {
  if (!pagefindPromise) {
    // webpackIgnore: the bundle is not part of the webpack build. It is
    // written after the build, and the browser fetches it from the site.
    const bundle = `${baseUrl}pagefind/pagefind.js`;
    pagefindPromise = import(/* webpackIgnore: true */ bundle).then(
      async (pagefind) => {
        // Set, not left to Pagefind's guess from the bundle's location: the
        // index holds routes without the baseUrl (see src/search.cts).
        await pagefind.options({baseUrl});
        await pagefind.init();
        return pagefind;
      },
    );
    pagefindPromise.catch(() => {
      pagefindPromise = null;
    });
  }
  return pagefindPromise;
}

/** Turn Pagefind's per-page data into groups of selectable hits. */
function toGroups(pages) {
  return pages.map((page) => {
    const sections = (page.sub_results ?? [])
      .slice(0, MAX_SECTIONS_PER_PAGE)
      .map((sub) => ({
        // The first sub-result is the text above the first heading; it is
        // titled with the page title, which the group label already shows.
        title: sub.url === page.url ? 'Overview' : sub.title,
        url: sub.url,
        excerpt: sub.excerpt,
      }));
    return {
      title: page.meta?.title ?? page.url,
      url: page.url,
      hits: sections.length > 0 ? sections : [{title: 'Overview', url: page.url, excerpt: page.excerpt}],
    };
  });
}

function SearchIcon({className}) {
  return (
    <svg className={className} width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
      <path
        d="M14.386 14.386l4.088 4.088-4.088-4.088A7.533 7.533 0 1 1 3.733 3.733a7.533 7.533 0 0 1 10.653 10.653z"
        stroke="currentColor"
        fill="none"
        fillRule="evenodd"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.6"
      />
    </svg>
  );
}

function SearchModal({baseUrl, onClose}) {
  const history = useHistory();
  const ids = useId();
  const listId = `${ids}-list`;
  const titleId = `${ids}-title`;
  const inputRef = useRef(null);
  const dialogRef = useRef(null);

  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('loading'); // loading | ready | unavailable
  const [groups, setGroups] = useState([]);
  const [searching, setSearching] = useState(false);
  const [active, setActive] = useState(0);

  const hits = groups.flatMap((group) => group.hits);

  useEffect(() => {
    inputRef.current?.focus();
    let cancelled = false;
    loadPagefind(baseUrl).then(
      () => !cancelled && setStatus('ready'),
      () => !cancelled && setStatus('unavailable'),
    );
    return () => {
      cancelled = true;
    };
  }, [baseUrl]);

  useEffect(() => {
    if (status !== 'ready') return undefined;
    const term = query.trim();
    if (term === '') {
      setGroups([]);
      setSearching(false);
      return undefined;
    }

    let cancelled = false;
    setSearching(true);
    (async () => {
      const pagefind = await loadPagefind(baseUrl);
      // Resolves to null when a newer keystroke superseded this search.
      const search = await pagefind.debouncedSearch(term, {}, 150);
      if (search === null || cancelled) return;
      const pages = await Promise.all(search.results.slice(0, MAX_PAGES).map((r) => r.data()));
      if (cancelled) return;
      setGroups(toGroups(pages));
      setActive(0);
      setSearching(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [query, status, baseUrl]);

  // Keep the highlighted hit in view while arrowing through a long list.
  useEffect(() => {
    document.getElementById(`${ids}-hit-${active}`)?.scrollIntoView({block: 'nearest'});
  }, [active, ids]);

  const go = useCallback(
    (url) => {
      onClose();
      history.push(url);
    },
    [history, onClose],
  );

  function onKeyDown(event) {
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
    } else if (event.key === 'ArrowDown' && hits.length > 0) {
      event.preventDefault();
      setActive((i) => (i + 1) % hits.length);
    } else if (event.key === 'ArrowUp' && hits.length > 0) {
      event.preventDefault();
      setActive((i) => (i - 1 + hits.length) % hits.length);
    } else if (event.key === 'Enter' && hits[active]) {
      event.preventDefault();
      go(hits[active].url);
    } else if (event.key === 'Tab') {
      // Keep focus inside the dialog: the input and the close button.
      const focusable = dialogRef.current?.querySelectorAll('input, button');
      if (!focusable || focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
  }

  const term = query.trim();
  let message = null;
  if (status === 'loading') {
    message = 'Loading search…';
  } else if (status === 'unavailable') {
    message =
      process.env.NODE_ENV === 'production'
        ? 'Search is not available right now.'
        : 'Search runs on a production build. Run yarn build, then yarn serve.';
  } else if (term === '') {
    message = 'Type to search this documentation.';
  } else if (!searching && hits.length === 0) {
    message = `No results for “${term}”.`;
  }

  const announcement =
    status === 'ready' && term !== '' && !searching
      ? `${hits.length} result${hits.length === 1 ? '' : 's'}`
      : '';

  let hitIndex = -1;

  return (
    <div
      className={styles.backdrop}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}>
      <div
        ref={dialogRef}
        className={styles.modal}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onKeyDown={onKeyDown}>
        <h2 id={titleId} className={styles.visuallyHidden}>
          Search this documentation
        </h2>
        <div className={styles.searchRow}>
          <div className={styles.form}>
            <SearchIcon className={styles.formIcon} />
            <input
              ref={inputRef}
              className={styles.input}
              type="search"
              role="combobox"
              aria-label="Search this documentation"
              aria-expanded={hits.length > 0}
              aria-controls={listId}
              aria-autocomplete="list"
              aria-activedescendant={hits.length > 0 ? `${ids}-hit-${active}` : undefined}
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              enterKeyHint="go"
              placeholder="Search this documentation"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>
          <button type="button" className={styles.close} onClick={onClose}>
            Close
          </button>
        </div>

        <div className={styles.results}>
          {message && <p className={styles.message}>{message}</p>}
          <ul id={listId} role="listbox" aria-label="Search results" className={styles.list}>
            {groups.map((group, groupIndex) => (
              <li key={group.url} role="presentation">
                <div id={`${ids}-group-${groupIndex}`} className={styles.groupLabel}>
                  {group.title}
                </div>
                <ul role="group" aria-labelledby={`${ids}-group-${groupIndex}`} className={styles.list}>
                  {group.hits.map((hit) => {
                    hitIndex += 1;
                    const index = hitIndex;
                    const selected = index === active;
                    return (
                      <li
                        key={index}
                        id={`${ids}-hit-${index}`}
                        role="option"
                        aria-selected={selected}
                        className={clsx(styles.hit, selected && styles.hitActive)}
                        onMouseMove={() => !selected && setActive(index)}>
                        <a
                          href={hit.url}
                          tabIndex={-1}
                          onClick={(event) => {
                            // Let modified clicks open a new tab as usual.
                            if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
                            event.preventDefault();
                            go(hit.url);
                          }}>
                          <span className={styles.hitTitle}>{hit.title}</span>
                          {/* Pagefind escapes excerpts and adds only <mark>. */}
                          <span className={styles.hitExcerpt} dangerouslySetInnerHTML={{__html: hit.excerpt}} />
                        </a>
                      </li>
                    );
                  })}
                </ul>
              </li>
            ))}
          </ul>
        </div>

        <div className={styles.footer} aria-hidden="true">
          <span>
            <kbd>↑</kbd>
            <kbd>↓</kbd> to navigate
          </span>
          <span>
            <kbd>↵</kbd> to open
          </span>
          <span>
            <kbd>esc</kbd> to close
          </span>
        </div>
        <div className={styles.visuallyHidden} aria-live="polite">
          {announcement}
        </div>
      </div>
    </div>
  );
}

export default function SpokeSearch() {
  const {siteConfig} = useDocusaurusContext();
  const buttonRef = useRef(null);
  const [open, setOpen] = useState(false);
  const [modKey, setModKey] = useState('Ctrl');

  const close = useCallback(() => {
    setOpen(false);
    buttonRef.current?.focus();
  }, []);

  useEffect(() => {
    // Server render says Ctrl; the browser corrects it after hydration.
    if (/Mac|iPhone|iPad/.test(navigator.platform)) setModKey('⌘');

    function onKeyDown(event) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setOpen((wasOpen) => !wasOpen);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previous;
    };
  }, [open]);

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className={clsx('DocSearch DocSearch-Button', styles.button)}
        aria-label="Search this documentation"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}>
        <span className="DocSearch-Button-Container">
          <SearchIcon className="DocSearch-Search-Icon" />
          <span className="DocSearch-Button-Placeholder">Search</span>
        </span>
        <span className="DocSearch-Button-Keys" aria-hidden="true">
          <kbd className="DocSearch-Button-Key">{modKey}</kbd>
          <kbd className="DocSearch-Button-Key">K</kbd>
        </span>
      </button>
      {open && createPortal(<SearchModal baseUrl={siteConfig.baseUrl} onClose={close} />, document.body)}
    </>
  );
}
