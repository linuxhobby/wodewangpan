/** 飞书 interactive 卡片的共享元素与语义色口径。 */
export const LEVELS = Object.freeze({ info: 'blue', warn: 'orange', ok: 'green', alert: 'red' });

export const md = (content) => ({ tag: 'div', text: { tag: 'lark_md', content } });
export const hr = () => ({ tag: 'hr' });

export const cardHeader = (title, level = 'info') => ({
  template: LEVELS[level] || LEVELS.info,
  title: { tag: 'plain_text', content: title },
});
