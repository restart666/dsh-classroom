// 浏览器端很薄：注册「共学讲堂」页签，把整个互动界面装进同源 iframe。
// 界面本体在 web/ 中，宿主通过 /dsh-classroom/ 提供；无需任何第三方前端依赖。
window.__ModuleLoader__.load({
  id: 'dsh-classroom',
  factory: (require) => {
    const React = require('react');
    const STUDIO_URL = '/dsh-classroom/';

    function MotorStudioTab() {
      return React.createElement('iframe', {
        src: STUDIO_URL,
        title: '共学讲堂 · 多页互动白板',
        className: 'dms-studio-frame',
        style: {
          display: 'block',
          width: '100%',
          height: '100%',
          minHeight: '320px',
          border: '0',
          background: '#f2eee4',
        },
      });
    }

    return {
      inject: ['slots', 'sidebarRightTabs'],
      apply(ctx) {
        ctx.effect(() => ctx.sidebarRightTabs.register({
          id: 'classroom',
          kind: 'classroom',
          title: () => '共学讲堂',
          // 右栏「开始」页 / 「更多工具」的入口来自这里，而不是自动来自页签类型。
          guide: [{
            id: 'dsh-classroom',
            title: () => '共学讲堂',
            description: () => '读资料写多页白板 · 随堂题 · 回看旧页',
            order: -100,
          }],
        }), 'dsh-classroom: sidebar tab type');
        ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
          name: 'sidebar.right.pane.tab',
          key: 'classroom',
        }, MotorStudioTab));
      },
    };
  },
});
