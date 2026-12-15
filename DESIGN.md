# Zachcianka

Give the list the entire screen. A large left-aligned title, a compact toolbar and an inset group of rows carry the hierarchy. Show what is shared and with whom before asking anyone to write. Keep people, notes and settings in the same visual language as the lists.

- Use the device system font (SF Pro on Apple devices), dynamic type, tabular counts, 34px large titles, 17px body and 14px secondary text. Choose weight and grouping before adding labels. Keep fields at least 16px.
- Space related content in 4px steps. Use 16px page gutters, 12px row gaps and inset separators. Use one surface per group. Emoji and photos are data. Symbols are actions.
- Use label, secondary label, grouped background and surface colors from the active scheme. Personal colors apply across the app. A list can supply a shared accent. Preserve text contrast even with a pale custom color.
- Reserve translucent glass for floating navigation and temporary controls. Provide opaque equivalents for reduced transparency and higher contrast. Keep blur off list rows and scrolling content.
- Keep the creation button centered above the mobile tab bar. Its action follows the current view. All four tabs keep their positions. Keep all touch targets at least 44px. Keep common actions available without a swipe. Track the finger directly, settle on release and honor reduced motion and keyboard input.
- Check 320px, 390px, Android and desktop widths with actual text, long names and both themes. Compare real renders before delivery. Test open, cancel, save and retry under latency.

## Motion timeline

| Element | Role | Starts | Duration | Motion | Relationship |
| --- | --- | --- | --- | --- | --- |
| Navigation lens | Lead | Touch | Spring with 230ms lift | Horizontal translation | Follows the finger until release |
| Selected panel | Support | Selection | 170ms | Fade and 7px lift | Moves as one when the lens settles |
| Checklist tick | Lead | Tap | 140ms | Scale and fade | Confirms input immediately |
| Completed row | Support | 160ms | 180ms | Reposition | Waits for the tick to become legible |
| Drawer | Lead | Open | 390ms | Vertical travel | On drag the finger takes over |
| Backdrop | Support | Open | 390ms | Opacity | Follows the drawer throughout |
| Detail page | Lead | Push or back | 245ms | 36px horizontal slide and fade | Reverses on return |
| Disclosure | Lead | Toggle | 240ms open, 185ms close | Clip and translate | The following rows track the reveal |
| Confirmation | Lead | Ask | 255ms open, 145ms close | Small lift and scale | Backdrop fades independently |
| Menu | Lead | Tap | 160ms | Scale from the trigger | Content travels with the surface |

Long lists never enter row by row. Header text stays stable while switching filters. Backdrops stay flat. Keyboard actions skip spatial motion. In a recording, scrub the first frame after a tab drag, then the tick immediately before a completed row moves. Check on a phone whether an interrupted drawer can be caught without a jump.

## References

[Apple’s materials guidance](https://developer.apple.com/design/human-interface-guidelines/materials) informed the translucent control layer. [Common signs of generated UI](https://strictthemes.com/guides/ai-slop-ui-tells/) informed the review of hierarchy, repeated cards and decorative effects. Keep the system font and let real list content supply the visual variety.
