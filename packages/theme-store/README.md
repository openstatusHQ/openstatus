# Community Themes

**Help us build epic status page themes!**

This directory contains community-contributed themes for openstatus status pages. These themes allow users to customize the visual appearance of their status pages with different color schemes and design styles.

## What are Community Themes?

Community themes are predefined color schemes that users can apply to their status pages. Each theme includes:
- **Light mode** colors for bright environments
- **Dark mode** colors for low-light environments  
- **Consistent design** that works across all status page components
- **Accessibility** considerations for better readability

## Themes Examples

- **Openstatus** - The standard openstatus theme
- **Openstatus (Rounded)** - The rounded openstatus theme (similar to the legacy page)
- **Supabase** - Theme matching Supabase's brand colors
- **GitHub (High Contrast)** - High contrast theme inspired by GitHub's design
- **Probo** - Theme matching Probo's brand colors

## Creating a New Theme

Want to contribute a theme?

> **Tip:** If you use AI agents, install the [`openstatus-theme` skill](https://github.com/openstatusHQ/skills/tree/main/skills/openstatus-theme) with `npx skills add openstatushq/skills --skill openstatus-theme` to get guided help through palette design, accessibility checks, file scaffolding, and PR submission.

We only support themes via GitHub contributions to keep a certain version control. You can:

- Configure your theme at [themes.openstatus.dev](https://themes.openstatus.dev/?b=true) and copy it as a TypeScript file, JSON or CSS
- Let your agent design it: **Copy prompt** in the builder hands your agent the current configuration and the JSON shape to reply with; **Paste** applies the reply (JSON, the `.ts` theme file, or `:root { } / .dark { }` CSS) to the preview
- Preview the builder theme on a full status page with **Test it** on the explorer page
- Directly test by running it locally

### 1. Run the project

Start by forking the openstatus repository to your GitHub account and run the command `dev:status-page` locally following [Getting Started](https://github.com/openstatusHQ/openstatus?tab=readme-ov-file#getting-started-) steps.

Once you run the `@openstatus/status-page` app, e.g. via the following command in the root directory:

```bash
pnpm dev:status-page
```

You can either access [localhost:3000](http://localhost:3000) to see the theme explorer or [localhost:3000/status](http://localhost:3000/status) to have a status page with seeded entries. On the bottom right is a configuration button which has access to settings, including the community theme.

> If something is off, our you think improvements can be made, feel free to raise an issue, join Discord, or DM us!

### 2. Create Your Theme File

Create a new TypeScript file in this directory (e.g., `my-theme.ts`). You can copy an existing theme file as a starting template.

### 3. Define Your Theme

Your theme file should export a constant that matches the `Theme` interface:

```typescript
import type { Theme } from "./types";

export const MY_THEME = {
  id: "my-theme", // Unique identifier (kebab-case)
  name: "My Awesome Theme", // Display name
  author: { 
    name: "@yourusername", 
    url: "https://github.com/yourusername" // Add your personal website or a social link
  },
  light: {
    // CSS custom properties for light mode
    "--background": "oklch(100% 0 0)",
    "--foreground": "oklch(20% 0 0)",
    // ... more variables
  },
  dark: {
    // CSS custom properties for dark mode
    "--background": "oklch(10% 0 0)",
    "--foreground": "oklch(90% 0 0)",
    // ... more variables
  },
} as const satisfies Theme;
```

You don't need to add every single css var from the `THEME_VAR_NAMES` list.

### 4. Add to Theme Registry

Update `index.ts` to include your theme in the `THEMES_LIST` array.

```typescript
const THEMES_LIST = [
  OPENSTATUS_THEME,
  OPENSTATUS_ROUNDED_THEME,
  //...
  MY_THEME
] satisfies Theme[];

```

### 5. Submit a Pull Request

Create a pull request with your theme for review.

## Design Guidelines

### Color System
- Use **OKLCH color space** for better perceptual uniformity (but all css color specs are supported)
- Ensure sufficient contrast ratios for accessibility
- Test both light and dark modes thoroughly

### Theme Requirements
- ✅ **Consistent design** - All components should feel cohesive
- ✅ **Both modes** - Must support light and dark variants
- ✅ **Accessibility** - Meet WCAG contrast guidelines
- ✅ **Unique ID** - Use descriptive, kebab-case identifiers
- ❌ **No "Christmas tree"** - Avoid overly colorful or distracting designs

### Available CSS Variables
Themes can customize these CSS custom properties:
- `--background`, `--foreground` - Base colors
- `--primary`, `--secondary`, `--accent` - Brand colors  
- `--success`, `--warning`, `--destructive` - Status colors
- `--border`, `--input`, `--ring` - Interactive elements
- `--muted`, `--muted-foreground` - Subtle text and backgrounds
- And many more... (see `types.ts` for the complete list)

## Testing Your Theme

Before submitting:
1. Test your theme on a status page
2. Verify both light and dark modes work correctly
3. Check accessibility with browser dev tools
4. Ensure all status indicators (operational, degraded, etc.) are clearly distinguishable

To test a theme on non-development environment, you can use the `sessionStorage.setItem("community-theme", "true");`. It will open a floating button on the right left corner where you can choose between the themes and dark/light mode.

## Questions?

Need help creating a theme? Open an issue or reach out to the openstatus community!
