// Inspect actual rendered neutral chrome instead of sampling semantic accents.
export const neutralSurfaceTokens = [
  "--background",
  "--card",
  "--popover",
  "--foreground",
  "--muted",
  "--muted-foreground",
  "--border",
  "--input",
  "--ge-shell",
  "--ge-surface",
  "--ge-subtle",
  "--ge-line",
];

export function neutralSurfaceProbe(selectors) {
  return `(() => {
    const root = getComputedStyle(document.documentElement);
    return {
      tokens: Object.fromEntries(${JSON.stringify(neutralSurfaceTokens)}.map(key => [key, root.getPropertyValue(key).trim()])),
      surfaces: ${JSON.stringify(selectors)}.map(selector => {
        const e = [...document.querySelectorAll(selector)].find(el => el.getClientRects().length && getComputedStyle(el).visibility !== "hidden");
        if (!e) throw new Error("Missing theme surface: " + selector);
        const style = getComputedStyle(e);
        return { selector, background: style.backgroundColor, border: style.borderBottomColor, radius: style.borderTopLeftRadius };
      }),
    };
  })()`;
}

// The actual painted diff must distinguish both kinds of change from context.
// This catches missing vendor CSS and invalid theme variables in the fixture.
export const diffSemanticProbe = `(() => {
  const color = name => {
    const cell = [...document.querySelectorAll('td[style*="' + name + '"]')].find(e => e.getClientRects().length);
    if (!cell) throw new Error("Missing visible diff cell " + name);
    return getComputedStyle(cell).backgroundColor;
  };
  return {
    add: color("--diff-add-content--"),
    del: color("--diff-del-content--"),
    plain: color("--diff-plain-content--"),
    dark: document.documentElement.classList.contains("dark"),
    syntax: Object.fromEntries(["fg","comment","keyword","string","number","variable","func","type","tag","attr"].map(key => [key, getComputedStyle(document.documentElement).getPropertyValue("--gd-syn-" + key).trim()])),
    highlight: ["--diff-add-content-highlight--","--diff-del-content-highlight--"].map(key => getComputedStyle(document.querySelector(".diff-style-root")).getPropertyValue(key).trim()),
  };
})()`;

export function assertSemanticDiff(assert, colors) {
  for (const color of [colors.add, colors.del, colors.plain]) {
    assert.notEqual(color, "rgba(0, 0, 0, 0)", "diff surface must be painted");
  }
  assert.notEqual(colors.add, colors.del);
  assert.notEqual(colors.add, colors.plain);
  assert.notEqual(colors.del, colors.plain);
  if (colors.dark) {
    const luminance = (color) => {
      const rgb = color.startsWith("#")
        ? [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16))
        : color
            .match(/\d+(?:\.\d+)?/g)
            .slice(0, 3)
            .map(Number);
      return rgb
        .map((c) => c / 255)
        .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
        .reduce((total, v, i) => total + v * [0.2126, 0.7152, 0.0722][i], 0);
    };
    for (const bg of [colors.add, colors.del, ...colors.highlight]) {
      for (const [name, fg] of Object.entries(colors.syntax)) {
        const a = luminance(fg),
          b = luminance(bg);
        assert.ok(
          (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) >= 4.5,
          "Dark syntax contrast: " + name + " on " + bg,
        );
      }
    }
  }
}

// Fixed supported product palette inventory. The contract tests compare this
// independently with the production theme list so a newly added palette cannot
// silently skip visual renderer coverage.
export const LIGHT_MATRIX = Object.freeze([
  "light",
  "warm-paper",
  "mist-blue",
  "sage",
  "soft-lavender",
  "teal",
  "indigo",
  "amber",
  "rose",
  "ink-gray",
  "light-white",
  "warm-paper-white",
  "mist-blue-white",
  "sage-white",
  "soft-lavender-white",
  "teal-white",
  "indigo-white",
  "amber-white",
  "rose-white",
  "ink-gray-white",
]);
export const DARK_MATRIX = Object.freeze([
  "dark",
  "slate",
  "warm-graphite",
  "deep-ocean",
  "smoked-violet",
  "teal-dark",
  "indigo-dark",
  "amber-dark",
  "rose-dark",
  "ink-gray-dark",
]);
export const FULL_THEME_MATRIX = Object.freeze([
  ...LIGHT_MATRIX,
  ...DARK_MATRIX,
]);
export const BASE_THEME_MATRIX = Object.freeze([
  "light",
  "light-white",
  "dark",
  "slate",
]);

export function themeGeometryProbe(selectors, palette) {
  return `(() => {
    const root=document.documentElement;
    return {theme:root.dataset.theme,dark:root.classList.contains("dark"),
      overflow:root.scrollWidth-root.clientWidth,
      surfaces:${JSON.stringify(selectors)}.map(selector=>{
        const e=[...document.querySelectorAll(selector)].find(el=>el.getClientRects().length&&getComputedStyle(el).visibility!=="hidden");
        if(!e)throw Error("Missing actual theme surface "+selector);
        const r=e.getBoundingClientRect();
        return {selector,w:r.width,h:r.height,x:r.x,y:r.y,right:r.right,bottom:r.bottom};
      }),viewport:[innerWidth,innerHeight],expected:${JSON.stringify(palette)}};
  })()`;
}
export function assertThemeGeometry(assert, sample, palette) {
  assert.equal(sample.theme, palette);
  assert.equal(sample.dark, DARK_MATRIX.includes(palette));
  assert.ok(sample.overflow <= 1, JSON.stringify(sample));
  for (const r of sample.surfaces) {
    assert.ok(
      r.w > 0 &&
        r.h > 0 &&
        r.x >= -1 &&
        r.right <= sample.viewport[0] + 1 &&
        r.y >= -1 &&
        r.bottom <= sample.viewport[1] + 1,
      JSON.stringify(sample),
    );
  }
}
