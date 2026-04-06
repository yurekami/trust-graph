import { toast } from './api.js';

const routes = {
  dashboard:   () => import('./pages/dashboard.js'),
  entities:    () => import('./pages/entities.js'),
  trust:       () => import('./pages/trust.js'),
  blueprints:  () => import('./pages/blueprints.js'),
  search:      () => import('./pages/search.js'),
  researchers: () => import('./pages/researchers.js'),
  feed:        () => import('./pages/feed.js'),
};

async function navigate(hash) {
  const page = (hash.replace('#', '') || 'dashboard');
  const validPage = routes[page] ? page : 'dashboard';

  document.querySelectorAll('nav a').forEach(a => {
    a.classList.toggle('active', a.getAttribute('href') === '#' + validPage);
  });

  const app = document.getElementById('app');
  app.innerHTML = '<div class="loading-placeholder" aria-live="polite">Loading...</div>';

  try {
    const mod = await routes[validPage]();
    app.innerHTML = '';
    await mod.render(app);
  } catch (e) {
    app.innerHTML = `<p class="error-message">Failed to load page.</p>`;
    toast(`Failed to load page: ${e.message}`, 'error');
  }
}

window.addEventListener('error', (e) => {
  toast(`Unexpected error: ${e.message}`, 'error');
});

window.addEventListener('unhandledrejection', (e) => {
  toast(`Unhandled error: ${e.reason?.message ?? String(e.reason)}`, 'error');
});

window.addEventListener('hashchange', () => navigate(location.hash));
window.addEventListener('load', () => navigate(location.hash || '#dashboard'));
