// 一個一個載入功能模組。某個模組壞了（例如手機上的頁面是部署前的舊版）不會拖垮其他功能；
// 失敗的名單交給 entry.js，由它決定要不要自動重新整理一次。
const names = ['boat', 'learning', 'events', 'tasks', 'member-prayer', 'member-admin', 'inbox', 'guide', 'profile-prompt', 'composer', 'series-topic', 'devotion', 'news', 'feedback', 'event-cover', 'search'];
export const failed = [];
for (const name of names) {
  try {
    await import('./' + name + '.js');
  } catch (error) {
    console.error('Voyage module failed:', name, error);
    failed.push(name + '：' + (error?.message || error));
  }
}
