# Design System Master File — Seal Workbench Aurora

> **LOGIC:** 本文件是当前实现的唯一视觉来源。页面级覆盖写在 `pages/[page-name].md`。
> 上一版极简黑白方案保留在 `design-system/seal-workbench/MASTER.md`，仅作历史参考。

**项目:** 电子签章工作台 (Seal Workbench)
**生成:** 2026-11-26 · ui-ux-pro-max（style: glassmorphism / typography: Friendly SaaS / color: Educational App + Social 扩展）
**技术栈:** Vite + React 18 + 原生 CSS（无 Tailwind）
**图标:** Phosphor（`@phosphor-icons/react`）

---

## 风格定位

- 玻璃拟态（Glassmorphism）：`backdrop-filter: blur(20px) saturate(180%)`，半透明白层 + 1px 高光边框。
- 苹果式层次：大圆角（20/24px）、柔和多层投影、顶部高光内阴影、彩色渐变按钮。
- 活泼底色：aurora 渐变网格 + 三团缓慢漂移的彩色光晕（仅 transform 动画，GPU 友好）。
- 控件触达尺寸 ≥ 44px，焦点环始终可见，`prefers-reduced-motion` 全量降级。

## 色彩令牌

| 角色 | 浅色 | 深色 | CSS 变量 |
|------|------|------|----------|
| 主色 | `#4F46E5` | `#4F46E5` | `--primary` |
| 次色 | `#818CF8` | `#818CF8` | `--secondary` |
| 强调 | `#EA580C` | `#EA580C` | `--accent` |
| 背景 | `#EEF2FF` | `#1E1B4B` 55% + 黑 | `--background` |
| 前景 | `#1E1B4B` | `#EEF2FF` | `--foreground` |
| 玻璃面 | `rgba(255,255,255,.78)` | `rgba(255,255,255,.09)` | `--card` |
| 实心面 | `#FFFFFF` | `#1F1D3A` | `--card-solid` |
| 弱化文字 | `#475569` | `#C7D2FE` | `--muted-foreground` |
| 描边 | `rgba(255,255,255,.72)` | `rgba(255,255,255,.16)` | `--border` |
| 发丝线 | `rgba(99,102,241,.18)` | `rgba(255,255,255,.12)` | `--hairline` |
| 危险 | `#DC2626` | `#DC2626` | `--destructive` |
| 焦点 | `#4F46E5` | `#818CF8` | `--ring` |

Aurora 光晕色：`#4F46E5` / `#818CF8` / `#E11D48` / `#F97316` / `#2563EB`。

## 字体

- 标题与正文同族：**Plus Jakarta Sans**（`@fontsource-variable/plus-jakarta-sans`），本地打包。
- 基准字号 16px / 行高 24px；元信息 12–13px；不得低于 12px。

## 动效

| 令牌 | 值 | 用途 |
|------|-----|------|
| `--ease` | `cubic-bezier(0.32, 0.72, 0, 1)` | 常规过渡、面板入场 |
| `--spring` | `cubic-bezier(0.34, 1.56, 0.64, 1)` | 按钮/印章按压与浮起 |
| `--blur` | `20px` | 毛玻璃模糊半径 |

入场：面板 `rise` 700ms 依次延迟 0/80/160ms；光晕 `float` 26s 往复；toast 600ms。

## 组件规范

```css
/* 玻璃面板 */
.panel {
  background: var(--card);
  backdrop-filter: blur(var(--blur)) saturate(180%);
  border: 1px solid var(--border);
  border-radius: 20px;
  box-shadow: 0 18px 40px rgba(79,70,229,.14), inset 0 1px 0 rgba(255,255,255,.5);
}

/* 主按钮 */
.button.primary { background: linear-gradient(135deg, var(--primary), var(--secondary)); color: #fff; }

/* 主 CTA（签署） */
.button.cta { background: linear-gradient(135deg, #F97316, var(--accent)); color: #1E1B4B; }

/* 输入聚焦 */
.field input:focus { border-color: var(--primary); box-shadow: 0 0 0 4px rgba(79,70,229,.18); }
```

## 硬性规则

- 禁止 emoji 当图标；统一 Phosphor，线宽一致（默认 regular）。
- 正文对比度 ≥ 4.5:1；玻璃层不透明度不得低于 0.78（浅色）以保证文字对比。
- 交互动画不得瞬时切换；按压反馈 `scale(0.97)`，浮起 `translateY(-2px)`。
- 禁止在玻璃面板上叠加多重边框阴影堆叠。
- `prefers-reduced-motion: reduce` 时全部动画与过渡降为 0.01ms。

## 交付前检查

- [ ] 图标全部来自 Phosphor，无 emoji
- [ ] 所有可点击元素有 `cursor: pointer`
- [ ] hover / active / focus 三态齐全
- [ ] 浅色与深色主题文字对比度 ≥ 4.5:1
- [ ] 键盘导航焦点可见
- [ ] 375 / 768 / 1024 / 1440 无横向滚动
- [ ] `prefers-reduced-motion` 已处理
