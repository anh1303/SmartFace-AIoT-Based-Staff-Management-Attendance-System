// Runs before styles and the React entry point so saved dark mode paints immediately.
try {
  if (localStorage.getItem('smartface_theme') === 'dark') {
    document.documentElement.classList.add('dark');
    document.documentElement.dataset.theme = 'dark';
  }
} catch {
  // Storage can be unavailable in private or restricted contexts.
}
