(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CobeProductImages = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const placeholder = '/images/placeholder.svg';
  const failed = new Set();
  function source(url) {
    const value = typeof url === 'string' ? url.trim() : '';
    return !value || failed.has(value) ? placeholder : value;
  }
  function loaded(image) {
    image.classList.add('loaded');
    image.parentElement?.classList.remove('is-loading');
  }
  function error(image) {
    loaded(image);
    const original = image.getAttribute('src');
    if (!original || original === placeholder) return;
    failed.add(original);
    image.src = placeholder;
  }
  function set(image, url) { image.src = source(url); }
  // A user-requested refresh may repair the same URL. Allow one new attempt.
  function retry(url) { failed.delete(typeof url === 'string' ? url.trim() : ''); }
  return { source, set, loaded, error, retry };
});
