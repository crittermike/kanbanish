/**
 * Predefined avatar colors for user display names.
 * Each color has good contrast against both dark and light backgrounds.
 */
const AVATAR_COLOR_NAMES = {
  '#f87171': 'Red',
  '#fb923c': 'Orange',
  '#fbbf24': 'Amber',
  '#a3e635': 'Lime',
  '#34d399': 'Emerald',
  '#22d3ee': 'Cyan',
  '#60a5fa': 'Blue',
  '#a78bfa': 'Violet',
  '#f472b6': 'Pink',
  '#e879f9': 'Fuchsia',
};

export const AVATAR_COLORS = Object.keys(AVATAR_COLOR_NAMES);

/** Human-readable name for an avatar color hex, falling back to the value itself. */
export const getAvatarColorName = (color) => AVATAR_COLOR_NAMES[color] || color;

/**
 * Generate a random display name from adjective + animal combinations.
 */
const ADJECTIVES = [
  'Happy', 'Brave', 'Clever', 'Swift', 'Gentle',
  'Mighty', 'Calm', 'Bold', 'Bright', 'Kind',
  'Witty', 'Lucky', 'Noble', 'Jolly', 'Keen',
];

const ANIMALS = [
  'Panda', 'Fox', 'Owl', 'Wolf', 'Bear',
  'Hawk', 'Dolphin', 'Tiger', 'Koala', 'Eagle',
  'Otter', 'Falcon', 'Lynx', 'Raven', 'Seal',
];

export const generateRandomName = () => {
  const adj = ADJECTIVES[Math.floor(Math.random() * ADJECTIVES.length)];
  const animal = ANIMALS[Math.floor(Math.random() * ANIMALS.length)];
  return `${adj} ${animal}`;
};

export const getRandomColor = () => {
  return AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)];
};

/**
 * Get initials from a display name (up to 2 characters).
 */
export const getInitials = (name) => {
  if (!name) return '?';
  const normalizedName = name.trim();
  if (!normalizedName) return '?';
  const parts = normalizedName.split(/\s+/);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }
  return normalizedName.slice(0, 2).toUpperCase();
};
