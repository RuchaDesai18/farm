const API = 'http://localhost:3000/api';
const getToken = () => localStorage.getItem('token');
const getAuthHeaders = () => ({ 'Authorization': `Bearer ${getToken()}`, 'Content-Type': 'application/json' });

async function fetchAuth(url, options = {}) {
  options.headers = { ...getAuthHeaders(), ...options.headers };
  const res = await fetch(`${API}${url}`, options);
  if (res.status === 401 || res.status === 403) {
    localStorage.clear();
    window.location.href = '/login.html';
    return null;
  }
  return res;
}

// Protect dashboard pages
const publicPages = ['index.html', 'login.html', 'register.html', '/'];
const isPublic = publicPages.some(p => location.pathname.includes(p));
if (!isPublic && !getToken()) window.location.href = '/login.html';

// Logout helper
function logout() {
  localStorage.clear();
  window.location.href = '/login.html';
}