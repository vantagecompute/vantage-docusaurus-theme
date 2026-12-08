import React from 'react';
import {useVantageNavbar} from '../useVantageNavbar';
import VantageLogo from './VantageLogo';

/**
 * The brand link. The centred title, version badge and spoke search are
 * Navbar/CenterTitle's, rendered by Navbar/Content.
 *
 * Replaces theme-classic's Logo outright instead of wrapping it, because the
 * href is not the site's to choose: the theme bakes it per variant (the docs
 * root for the public navbar, the developer overview for the developer one).
 * A plain anchor rather than @docusaurus/Link because the jump crosses SPA
 * boundaries and should be a full navigation. Same tab: command-click covers
 * "open in a new tab".
 *
 * The markup mirrors theme-classic's (navbar__brand > navbar__logo, plus
 * b.navbar__title) so Infima's and this theme's CSS keep applying. The logo is
 * an inline SVG rather than an <img> so its wordmark can follow the context
 * it sits on; see VantageLogo. On desktop the in-brand title is hidden by CSS
 * and Navbar/CenterTitle shows it in the middle of the bar instead.
 */
export default function NavbarLogo() {
  const {logoHref, title} = useVantageNavbar();

  return (
    <a className="navbar__brand" href={logoHref}>
      <div className="navbar__logo">
        <VantageLogo />
      </div>
      {title && <b className="navbar__title text--truncate">{title}</b>}
    </a>
  );
}
