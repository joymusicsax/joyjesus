// 首頁與團契回顧共用的 YouTube 播放器
export function player(video, { autoplay = false } = {}) {
  const element = document.createElement('iframe');
  element.src = 'https://www.youtube-nocookie.com/embed/' + encodeURIComponent(video.id) + '?rel=0&playsinline=1' + (autoplay ? '&autoplay=1' : '');
  element.title = video.title;
  element.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
  element.allowFullscreen = true;
  element.referrerPolicy = 'strict-origin-when-cross-origin';
  return element;
}

export function badge(video) {
  if (video.status === 'live') return '🔴 直播中';
  if (video.status !== 'upcoming') return '';
  const start = new Intl.DateTimeFormat('zh-TW', { timeZone: 'Asia/Taipei', month: 'numeric', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false });
  return '即將直播｜' + start.format(new Date(video.start));
}
