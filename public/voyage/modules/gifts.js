const axes = [
  ['prayer', '代禱者'],
  ['care', '關懷者'],
  ['mobilizing', '動員者'],
  ['service', '服務者'],
  ['teaching', '教導者'],
];
const namespace = 'http://www.w3.org/2000/svg';

export function giftTotal(scores) {
  return axes.reduce((total, [id]) => total + (Number(scores[id]) || 0), 0);
}

export function giftScale(crew) {
  const maximum = Math.max(100, ...crew.flatMap(member => axes.map(([id]) => Number(member.gifts?.[id]) || 0)));
  return Math.ceil(maximum / 100) * 100;
}

function shape(tag, attributes) {
  const element = document.createElementNS(namespace, tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  return element;
}

function coordinate(index, radius) {
  const angle = (2 * Math.PI * index / axes.length) - Math.PI / 2;
  return [150 + Math.cos(angle) * radius, 103 + Math.sin(angle) * radius];
}

function polygon(points) {
  return points.map(([x, y]) => Math.round(x * 10) / 10 + ',' + Math.round(y * 10) / 10).join(' ');
}

export function giftRadar(scores, maximum) {
  const figure = document.createElement('figure');
  figure.className = 'gift-figure';
  const title = document.createElement('figcaption');
  title.textContent = '五維恩賜分佈';
  figure.append(title);
  if (!scores) {
    const note = document.createElement('p');
    note.textContent = '暫時無法載入經驗值。';
    figure.append(note);
    return figure;
  }
  const svg = shape('svg', { viewBox: '0 0 300 208', class: 'gift-radar', 'aria-hidden': 'true' });
  const radius = 65;
  for (const fraction of [0.25, 0.5, 0.75, 1]) {
    svg.append(shape('polygon', { points: polygon(axes.map((_, i) => coordinate(i, radius * fraction))), class: 'gift-grid-line' }));
  }
  axes.forEach(([, name], i) => {
    const [x, y] = coordinate(i, radius);
    svg.append(shape('line', { x1: 150, y1: 103, x2: x, y2: y, class: 'gift-grid-line' }));
    const [labelX, labelY] = coordinate(i, radius + 28);
    const label = shape('text', { x: labelX, y: labelY, 'text-anchor': 'middle', 'dominant-baseline': 'middle' });
    label.textContent = name;
    svg.append(label);
  });
  const points = axes.map(([key], index) => coordinate(index, radius * (Number(scores[key]) || 0) / maximum));
  svg.append(shape('polygon', { points: polygon(points), class: 'gift-area' }));
  for (const [cx, cy] of points) svg.append(shape('circle', { cx, cy, r: 2.7, class: 'gift-point' }));
  const legend = document.createElement('dl');
  legend.className = 'gift-values';
  for (const [key, name] of axes) {
    const column = document.createElement('div');
    const label = document.createElement('dt');
    const value = document.createElement('dd');
    label.textContent = name;
    value.textContent = (Number(scores[key]) || 0) + ' 分';
    column.append(label, value);
    legend.append(column);
  }
  const scale = document.createElement('p');
  scale.className = 'post-date';
  scale.textContent = '外圈 ' + maximum + ' 分';
  figure.append(svg, legend, scale);
  return figure;
}
