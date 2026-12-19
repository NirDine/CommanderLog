// Runs before the page is drawn (a plain, blocking script in <head>). It only
// marks that scripts run, so effects that need script to finish (the card
// image fade-in) never leave anything hidden when scripts are off.
document.documentElement.classList.add('js');
