import React from 'react';
import Link from '@docusaurus/Link';
import useBaseUrl from '@docusaurus/useBaseUrl';
import {useVantageNavbar} from '../useVantageNavbar';

/**
 * The centre of the developer navbar: the project title, its version badge
 * and, after them, whatever Navbar/Content passes in (the spoke search). The
 * row is centred as one group, so the title and the search sit together in
 * the middle of the bar instead of the search drifting to the right edge.
 *
 * Its own component rather than part of Navbar/Logo, because theme-classic
 * also renders Navbar/Logo in the mobile drawer's header. A search rendered
 * there would mount twice and bind its keyboard shortcut twice.
 *
 * The title links to the site's own home, so a page that brings its own
 * navigation (an API reference such as Scalar's, which replaces the docs
 * sidebar) always has a way back to the docs. @docusaurus/Link: this jump
 * stays inside the site.
 *
 * Below 997px the title and version are hidden (Navbar/Logo shows the title
 * in the brand instead) and the row falls back into the bar's flow, so its
 * children sit just left of the right-hand buttons.
 */
export default function NavbarCenterTitle({children}) {
  const {title, version} = useVantageNavbar();
  const homeHref = useBaseUrl('/');

  if (!title && !version && !children) {
    return null;
  }

  return (
    <div className="navbar__center-title">
      {(title || version) && (
        <span className="navbar__center-title-label">
          {title && (
            <Link className="navbar__center-title-text" to={homeHref} title={`${title} documentation home`}>
              {title}
            </Link>
          )}
          {version && <span className="navbar__version-badge">{version}</span>}
        </span>
      )}
      {children}
    </div>
  );
}
