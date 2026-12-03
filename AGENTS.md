# Zasady Git i Commitów

1. Po zakończeniu wprowadzania jakichkolwiek zmian w kodzie i przed zakończeniem zadania, MUSISZ zaktualizować repozytorium zdalne, nadpisując całą dotychczasową historię jednym commitem.
2. Nazwa commita musi mieć format `<NAZWA_REPO><NUMER>`. Nazwy repozytoriów: `A`, `B`, `I`, `S`, `F`. Obecny commit ma mieć nazwę kolejnego commita, np. `I1`, `I2`, `A1`, `A2`.
3. Przed commitowaniem sprawdź ostatnią wiadomość commita. Jeśli nie ma jeszcze numerowanego commita, bieżący commit powinien mieć numer `1`; jeśli ma format `<NAZWA><NUMER>`, zwiększ numer o jeden (np. `I1` → `I2`).
4. Wykonaj w terminalu dokładnie poniższą komendę (nie używaj standardowego `git commit` ani `git push` bez spłaszczenia historii):

git squash-repo
