// Only the sign-in state. Study Mode data (subjects, files, history) shares localStorage and must survive a logout.
const AUTH_KEYS = ['isAuthenticated', 'user', 'userName', 'token'];

export function initAuth() {
    const logoutBtn = document.getElementById('logout-btn');
    if (logoutBtn && !window.isLoggedIn) {
        logoutBtn.textContent = 'Log in';
        logoutBtn.addEventListener('click', () => window.location.assign('login.html'));
    } else if (logoutBtn) {
        logoutBtn.addEventListener('click', async function() {
            // Ask the API to clear the httpOnly auth cookie; clearing web storage alone
            // would leave the session cookie valid in the browser.
            try {
                await fetch(`${window.API_BASE_URL}/auth/logout`, { method: 'POST', credentials: 'include' });
            } catch (e) {
                console.error('Logout request failed:', e);
            }
            AUTH_KEYS.forEach(key => { localStorage.removeItem(key); sessionStorage.removeItem(key); });
            window.location.replace('login.html');
        });
    }
}

// Auto-initialize if DOM is already loaded, otherwise wait
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initAuth);
} else {
    initAuth();
}
