import React from 'react';

export default function ThemeToggle({ theme, onChange }) {
  return (
    <button className="btn" onClick={() => onChange(theme === 'dark' ? 'light' : 'dark')}>
      Theme: {theme === 'dark' ? 'Dark' : 'Light'}
    </button>
  );
}

