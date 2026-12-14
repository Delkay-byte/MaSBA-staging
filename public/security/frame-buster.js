/*
 * Clickjacking control for GitHub Pages, which ignores frame-ancestors in a
 * meta CSP and does not let us set X-Frame-Options. External file by policy.
 */
(function () {
  'use strict';
  if (window.top === window.self) return;
  try {
    window.top.location = window.self.location;
  } catch (error) {
    document.documentElement.style.display = 'none';
  }
})();
