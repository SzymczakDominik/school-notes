// Publiczna konfiguracja frontendu (to NIE są sekrety). W GitHub Actions plik jest generowany
// z zmiennych repozytorium API_URL i GOOGLE_CLIENT_ID (patrz README).
window.APP_CONFIG = {
  API_URL: "",            // np. https://trycho-api-xxxxx-ew.a.run.app
  GOOGLE_CLIENT_ID: "",   // identyfikator klienta OAuth (Web)
  DEV_AUTH: false         // tylko lokalne testy z backendem DEV_AUTH=1
};
