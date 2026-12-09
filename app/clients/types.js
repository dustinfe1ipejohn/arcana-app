// Client type colors, taken from Monday's TYPE column and muted for the app.
export const TYPE_COLORS = {
  'Artist/Studio': '#037f4c',
  'Gallery/Art Institution': '#00c875',
  'Architect': '#ff007f',
  'Designer': '#ff5ac4',
  'Contractor/Fabricator': '#e484bd',
  'Commercial/Retail': '#216edf',
  'Individual': '#ffcb00',
  'Homeowner': '#007eb5',
  'Other': '#fdab3d',
};
export const typeStyle = (t) => {
  const c = TYPE_COLORS[t];
  if (!c) return { background: 'transparent', color: 'var(--mute)', borderColor: 'var(--line)' };
  return {
    background: `color-mix(in srgb, ${c} 16%, white)`,
    color: `color-mix(in srgb, ${c} 55%, #231F20)`,
    borderColor: `color-mix(in srgb, ${c} 35%, white)`,
  };
};
