// Runs in <head>, before the page paints.
(function() {
    // Study Mode lives entirely in this browser, so it is open to guests. Only Compete Mode needs an account.
    window.isLoggedIn = localStorage.getItem('isAuthenticated') === 'true' || sessionStorage.getItem('isAuthenticated') === 'true';

    const theme = localStorage.getItem('theme') || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    document.documentElement.classList.toggle('dark', theme === 'dark');
    document.documentElement.style.visibility = 'visible';
})();
