# fielddeck-plugin-jikimao

Fielddeck Plugin API 2 纯前端扩展插件（`scope: "client"`），提供：

1. **「极其猫 · 猫条流光」（`jikimao-fluid`）动态主题**
   - 粉 / 蓝 / 紫多团流体动态混色背景 + 强高斯模糊毛玻璃工作台质感（支持 `prefers-reduced-motion` 自动降级）
   - 每个窗口自动生成**随机起点与随机方向（顺时针 / 逆时针）**的异瞳长猫条圆角边框（含探头小猫爪与蓬松卷尾，避让顶部标题与操作按钮，不遮挡点击与拖拽）
   - 更大的窗口间距与圆角留白，兼容常规平铺窗口、容器（Container）以及浮动窗口
   - 右下角手托头小人常驻装饰，切换回其他主题时自动彻底清理所有 DOM 与监听器
2. **「极其猫」（`jikimao`）纯互动窗格**
   - 点击或按 `Space` / `Enter` 触发 Q 弹压缩回弹动画、表情切换（`idle` → `xd` → 连击 `grin` 彩蛋）与多套音效（`Q弹` / `喵喵` / `鸭鸭` / `静音`）
   - 纯本地视觉与音效交互，**不含任何监控、遥测、配额或网络轮询逻辑**

## 安装与启用

### 1. 通过命令行参数加载

```bash
fielddeck --plugin-dirs /path/to/fielddeck-plugin-jikimao --plugins system,services,terminal,files,jikimao
```

### 2. 通过环境变量与配置文件加载

```bash
export FIELDDECK_PLUGIN_DIRS="/path/to/fielddeck-plugin-jikimao"
```

在 `fielddeck.json` 中启用 `jikimao`：

```json
{
  "plugin_dirs": ["/path/to/fielddeck-plugin-jikimao"],
  "plugins": ["system", "services", "terminal", "files", "jikimao"]
}
```

## 使用方式

1. **切换动态主题**：打开 Fielddeck **全局设置 → 外观与主题**（或命令面板执行「切换主题」），选择 **「极其猫 · 猫条流光」**。
2. **打开互动窗格**：点击右上角 **添加窗口** 或在任意窗口选择窗口类型 **「极其猫」**（亦可通过命令面板输入 `极其猫` / `jikimao` 打开）。
3. **切换音效包**：在「极其猫」窗格底部胶囊条切换 `Q弹`、`喵喵`、`鸭鸭` 或 `静音`，偏好会自动保存到当前窗格参数。

## 本地验证

```bash
node checks/jikimao_smoke.mjs
```

## 许可证与第三方声明

- 本项目代码与原创装饰立绘采用 [MIT License](./LICENSE)。
- 互动表情精灵与音效素材源自 `yunjuanyunshu114-byte/antigravity-observer`（MIT License），详见 [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md)。
