/*
 * Icons (`:name:` in content): the SVGs of the code `/icons/` folder (/icons/<name>.svg).
 * (This XWalk site has no Document Authoring icon library, so there is no library index to ask
 * for: asking for /docs/library/icons.json answered 404 on every page with icons, an error in
 * the console and in Lighthouse's Best Practices.)
 */

/**
 * The URL of an icon in the code `/icons/` folder.
 * @param {string} name Icon name
 * @returns {string}
 */
function iconUrl(name) {
  return `${window.hlx.codeBasePath}/icons/${name}.svg`;
}

/**
 * Sets the source of every icon image in an element that has none yet (by its data-icon-name).
 * Code that copies icons before their source is set (e.g. the header building its menus from
 * the nav) calls this on the copies.
 * @param {Element} root
 */
export function setIconSources(root) {
  root.querySelectorAll('img[data-icon-name]:not([src])').forEach((img) => {
    img.src = iconUrl(img.dataset.iconName);
  });
}

/**
 * Adds an <img> to every undecorated icon in an element (`span.icon.icon-<name>`), as the
 * boilerplate does, with its source.
 * @param {Element} element Element containing icons
 */
export function decorateIcons(element) {
  element.querySelectorAll('span.icon').forEach((span) => {
    if (span.hasChildNodes()) return;
    const name = [...span.classList].find((c) => c.startsWith('icon-'))?.substring(5);
    if (!name) return;
    const img = document.createElement('img');
    img.dataset.iconName = name;
    img.alt = '';
    img.loading = 'lazy';
    img.width = 16;
    img.height = 16;
    img.src = iconUrl(name);
    span.append(img);
  });
}
