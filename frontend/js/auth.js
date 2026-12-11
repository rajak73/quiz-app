export function initAuth() {
    const logoutBtn = document.getElementById('logout-btn');
    if (logoutBtn) {
        logoutBtn.addEventListener('click', async function() {
            // Ask the API to clear the httpOnly auth cookie; clearing web storage alone
            // would leave the session cookie valid in the browser.
            try {
                await fetch(`${window.API_BASE_URL}/auth/logout`, { method: 'POST', credentials: 'include' });
            } catch (e) {
                console.error('Logout request failed:', e);
            }
            localStorage.removeItem('isAuthenticated'); sessionStorage.removeItem('isAuthenticated'); localStorage.clear();
            sessionStorage.clear();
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
