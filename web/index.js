import { mountFluidBackground } from './fluid-bg.js';
import { mountLongcatBorders } from './longcat-border.js';
import { mountJikimaoPane } from './jikimao-pane.js';

export const THEME_ID = 'jikimao-fluid';
export const PANE_TYPE = 'jikimao';

export function mountJikimaoTheme(ctx) {
  const bg = mountFluidBackground(ctx);
  const borders = mountLongcatBorders(ctx);
  let destroyed = false;

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    borders.destroy();
    bg.destroy();
  }

  return { destroy };
}

export function activate(api) {
  api.style('style.css');

  api.theme({
    id: THEME_ID,
    title: '极其猫 · 猫条流光',
    scheme: 'dark',
    density: 'spacious',
    description: '粉蓝紫流体混色毛玻璃背景 + 随机起点与方向猫条窗口边框 + 右下角手托头小人',
    css: 'theme.css',
    mount: mountJikimaoTheme,
  });

  api.pane({
    type: PANE_TYPE,
    title: '极其猫',
    icon: 'gamepad',
    description: '点击极其猫触发 Q 弹压缩回弹与音效（纯互动，无额外监控功能）',
    aliases: ['cat', 'neko', 'longcat', '猫条', '互动'],
    mount: mountJikimaoPane,
  });
}
