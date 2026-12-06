const svgNamespace = 'http://www.w3.org/2000/svg';
const sprite = new URL('../assets/icons.svg', import.meta.url).href;
const marine = new Set(['ocean', 'lifebuoy', 'boat', 'fishing', 'fishing-boat']);

export function iconLink(label, icon) {
  const link = document.createElement('a');
  link.className = 'icon-link';
  link.setAttribute('aria-label', label);
  link.title = label;
  const svg = document.createElementNS(svgNamespace, 'svg');
  svg.setAttribute('class', marine.has(icon) ? 'link-icon marine-icon' : 'link-icon');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const use = document.createElementNS(svgNamespace, 'use');
  use.setAttribute('href', sprite + '#' + icon);
  svg.append(use);
  link.append(svg);
  return link;
}
